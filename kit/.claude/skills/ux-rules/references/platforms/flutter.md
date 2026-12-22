# Checking in Flutter

Two ways: a widget test, which controls time and answers exactly, and the running app, which shows what a person sees. Say in the report which one you used.

## Bringing up a state

- Give the view a fake of its repository or HTTP client through the project's own injection, and answer each call with a `Completer`: not completed yet is loading, `complete([])` is none, one item, several hundred with the longest names, and `completeError(...)` is the failure.
- While a `Completer` is open use `tester.pump()`; `pumpAndSettle` times out on a spinner that never stops.
- In the running app, use a debug switch or a local fake server the project has to delay or fail an answer. On an Android emulator, `adb shell svc wifi disable` and `adb shell svc data disable` cut the network (enable them again after).

## UX-01

Tap, then `await tester.pump()` with the answer still open: a progress sign or a disabled control is there. Tap again and check the fake was called once. Complete with success and, in another test, with an error, and check each end. Pop the route before completing, then complete: no exception (`tester.takeException()` is null), as a `setState` after dispose would raise one.

## UX-02

Pump the view once per state and assert what is shown. With many items, set a small screen with `tester.view.physicalSize = const Size(360, 640); tester.view.devicePixelRatio = 1; addTearDown(tester.view.reset);` and scroll to the end: an overflow raises an exception in the test and striped bars in a debug run. Run it again with large text (`tester.platformDispatcher.textScaleFactorTestValue = 2;`, cleared in a tear-down).

## UX-03

Pump with the late data still open, take `final before = tester.getRect(find.byKey(targetKey));`, complete the `Completer`, `await tester.pumpAndSettle()`, and `expect(tester.getRect(find.byKey(targetKey)), before)`. In a list, scroll down first and then deliver new items: the item in view keeps its rect. In the running app, take a picture before and after the late content and compare the position of the target. Also open the keyboard: the focused field stays visible.

## UX-04

In each state count the main buttons: `expect(find.bySubtype<FilledButton>(), findsOneWidget)` with the project's main button type; a `FilledButton.tonal` is found too, so look at which ones are tonal. Include a floating action button in the count.

## UX-05

Complete the call with each failure the client can throw (no connection, timeout, 401, 403, 404, a validation error) and assert the text with `find.text` or the project's text key; no `Exception:` or status code alone reaches the screen. Check the message is still there after `tester.pump(const Duration(seconds: 10))` or has a way to bring it back, and that its retry calls the fake again and can succeed.

## UX-06

Do the destructive action, tap the undo (a `SnackBarAction` or the project's own), and assert the list and the stored data are as before, with the order. Then repeat and let the `SnackBar` close by itself (`tester.pump` past its duration, then `pumpAndSettle`): the action is final only now. Leave the view while the undo is offered and check what happens is what was promised.

## UX-07

`await tester.enterText(find.byKey(fieldKey), 'kept')`, then in turn: complete the submit with an error; go back with `await tester.binding.handlePopRoute()` and return; switch tabs and return; change `tester.view.physicalSize` to rotate; let the data reload. Assert the text is still in the field. A view that may not be left with unsaved input asks first (`PopScope`). For an app the system closes in the background, `await tester.restartAndRestore()` shows what the state restoration keeps; in the running app, turn on "Don't keep activities" on an Android device, leave the app and return.
