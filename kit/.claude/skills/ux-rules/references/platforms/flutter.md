# Checking in Flutter

Two ways: a widget test, which controls time and answers exactly, and the running app, which shows what a person sees. Say in the report which one you used.

## Bringing up a state

- Give the view a fake of its repository or HTTP client through the project's own injection, and answer each call with a `Completer`: not completed yet is loading, `complete([])` is none, one item, several hundred with the longest names, and `completeError(...)` is the failure.
- While a `Completer` is open use `tester.pump()`; `pumpAndSettle` times out on a spinner that never stops.
- In the running app, use a debug switch or a local fake server the project has to delay or fail an answer. On an Android device or emulator, turn Wi-Fi and mobile data off (by hand, or with `adb shell svc wifi disable` and `adb shell svc data disable`), make sure the app really lost the network before you judge, and turn them on again after.

## UX-01

Tap, then `await tester.pump()` with the answer still open: a progress sign or a disabled control is there. Tap again, when the control is still there, and check the fake was called once. Complete with success and, in another test, with an error, and check each end.

For leaving, open the view on top of another one, as the app does, press, and then:

```dart
await tester.binding.handlePopRoute();
await tester.pump();
await tester.pump(const Duration(seconds: 1));
expect(find.byType(TheView), findsNothing);
call.complete(result);
await tester.pump();
```

The two pumps after the pop run the transition and dispose the view; without them the answer reaches a view that is still there. Nothing of the gone view may show afterwards. A late `setState` after dispose throws and fails the test by itself, so there is nothing to assert for it. Run it with success and with `completeError`.

## UX-02

Pump the view once per state and assert what is shown. With many items, set a small screen and large text before pumping:

```dart
tester.view.physicalSize = const Size(360, 640);
tester.view.devicePixelRatio = 1;
addTearDown(tester.view.reset);
tester.platformDispatcher.textScaleFactorTestValue = 2;
addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
```

Then scroll to the last item with `await tester.scrollUntilVisible(find.text(lastName), 500, maxScrolls: 1000);`. An overflow throws and fails the test (striped bars in a debug run). A lazy list builds an item only when it is reached, so scroll all the way.

## UX-03

Pump with the late data still open, take `final before = tester.getRect(find.byKey(targetKey));`, complete the `Completer`, `await tester.pumpAndSettle()`, and `expect(tester.getRect(find.byKey(targetKey)), before)`. In a list, scroll down first (`await tester.drag(find.byType(Scrollable), const Offset(0, -500))`, then `await tester.pumpAndSettle()`), take the rect of an item in view, then deliver new items: it stays.

For the keyboard, focus the field and then give the view the inset a keyboard takes, in physical pixels:

```dart
await tester.showKeyboard(find.byKey(fieldKey));
tester.view.viewInsets = const FakeViewPadding(bottom: 900);
addTearDown(tester.view.reset);
await tester.pumpAndSettle();
final top = (tester.view.physicalSize.height - tester.view.viewInsets.bottom) / tester.view.devicePixelRatio;
expect(tester.getRect(find.byKey(fieldKey)).bottom, lessThanOrEqualTo(top));
```

In the running app, take a picture before and after the late content and compare the position of the target, and open the keyboard: the focused field stays visible.

## UX-04

In each state count the main buttons, with the project's main button type in place of `FilledButton`:

```dart
final main = find.bySubtype<FilledButton>().evaluate().length + find.byType(FloatingActionButton).evaluate().length;
expect(main, lessThanOrEqualTo(1));
```

A view with no main action passes. `FilledButton.tonal` is found too and is not a main action: when the count is over 1, take the tonal ones out of it.

## UX-05

Complete the call with each failure the client can throw (no connection, timeout, 401, 403, 404, a validation error), one test each:

```dart
call.completeError(const SocketException('down'));
await tester.pumpAndSettle();
expect(find.text(noConnection), findsOneWidget);
expect(find.textContaining('Exception'), findsNothing);
await tester.pump(const Duration(seconds: 10));
await tester.pumpAndSettle();
expect(find.text(noConnection), findsOneWidget);
```

`noConnection` is the project's text for the failure; check that no status code alone reaches the screen either. The first `pumpAndSettle` starts the timer of a message that closes itself and the last one lets it leave; without them the check passes on a message a person no longer sees. A message that closes passes only when the view can bring it back: assert that way instead. Then tap the retry, `pump()`, check the fake was called again, complete the new call and check the error is gone.

## UX-06

Do the destructive action, `await tester.pumpAndSettle()`, tap the undo (`find.widgetWithText(SnackBarAction, 'Undo')`, or the project's own), settle, and assert the list on screen and the stored data are as before, in the same order.

Then do it again without the undo, and `await tester.pumpAndSettle()` first: the timer of a `SnackBar` starts when the bar has arrived.

- A `SnackBar` with an action does not close by itself, because `persist` is then true. It stays until its action or its close icon (`showCloseIcon`) is pressed, it is swiped away or the code hides it, unless it has `persist: false`. Find out what makes the action final then and do that: `await tester.drag(find.byType(SnackBar), const Offset(0, 200))`, the close icon, the next removing action or leaving the view. A delete that waits for the `closed` future of the bar must treat every reason but `SnackBarClosedReason.action` as final. A second `showSnackBar` waits behind a bar that stays, so the code has to hide the first one (`hideCurrentSnackBar`).
- For a bar that closes by itself (`persist: false`, or no action), `await tester.pump(const Duration(seconds: 10))` (longer than its duration) and `pumpAndSettle()`: the bar is gone and the action is final.

Leave the view while the undo is offered (`handlePopRoute()` and the two pumps of UX-01), let the bar end as above, and check what happens is what was promised.

For an action with no undo, assert the dialog names what will be lost and the fake was not called. Then, each in its own run, `await tester.tapAt(const Offset(5, 5))`, `await tester.sendKeyEvent(LogicalKeyboardKey.escape)` and `await tester.binding.handlePopRoute()`, settle, and the fake is still not called.

## UX-07

`await tester.enterText(find.byKey(fieldKey), 'kept')`, then each of these in its own test, ending in `expect(find.text('kept'), findsOneWidget)`:

- A failed submit: tap, `completeError(...)`, settle.
- An expired session: complete the submit with the error the client makes of a 401, settle, sign in on what opens, settle, and come back the way the app does.
- Back and return: `await tester.binding.handlePopRoute()`, settle, open the view again.
- Another tab and back: first `FocusManager.instance.primaryFocus?.unfocus(); await tester.pump();`, since a focused field is kept alive and hides the loss.
- Turning the screen: `tester.view.physicalSize = tester.view.physicalSize.flipped;` with `addTearDown(tester.view.reset)`, then settle.
- A reload of the data: trigger the refresh and complete it.
- Closing and starting the app: `await tester.pumpWidget(const SizedBox())`, then pump a new app over the same fake storage and open the view. Text held in a static or a global survives this in a test and not in the app, and so does a save made only in `dispose`, which a closed app never runs.

A view that cannot keep the input asks before the person leaves, and that passes too. For back, after `handlePopRoute()` and settling, the question is on screen and the text is still there (`PopScope`). In a desktop app, `final answer = tester.binding.handleRequestAppExit();`, settle, press the button of the question that stays, settle, and `expect(await answer, AppExitResponse.cancel)` (`AppLifecycleListener.onExitRequested`; `AppExitResponse` is in `dart:ui`). A phone closes an app without asking, so there the input has to be kept.

`await tester.restartAndRestore()` shows something narrower: what Flutter's state restoration brings back after the system ends an app in the background. It needs `restorationScopeId` on the app, `restorationId` on the field (or a `RestorableTextEditingController`) and a route that is restored itself (the home, or one pushed with `restorablePush`). It does not stand for a person closing the app, after which the restored state is gone. In the running app, close the app fully and start it again; on Android also turn on "Don't keep activities", leave the app and return.
