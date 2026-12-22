# Checking on the web

The examples use the browser's developer tools and Playwright; any driver that can intercept requests and read element positions does the same.

## Bringing up a state

- Slow: `await page.route('**/api/items*', async (route) => { await new Promise((done) => setTimeout(done, 5000)); await route.continue(); });`, or a slow throttling preset in the developer tools.
- Server error: `await page.route('**/api/items*', (route) => route.fulfill({ status: 500, body: '{}' }));`. No answer at all: `route.abort('failed')`, or `await context.setOffline(true)`, or request blocking in the developer tools.
- None, one, many: `route.fulfill({ json: [] })`, then one item, then several hundred with the longest names the data allows, in the shape the real answer has.
- Session expired: fulfill with status 401, or delete the session cookie.

Set the route before the page loads or before the press that sends the request, and remove it with `page.unroute` to see the recovery.

## UX-01

Delay the request, then press: within a moment the pressed control shows it is working and a second press sends nothing (count the requests with `page.on('request', ...)`). Then let it succeed and, in a second run, fail, and watch each end. Also leave the view while the request runs (back button, another route) and return: nothing late overwrites the new view, and the console has no error.

## UX-02

Fulfill the list request with nothing, one, many, a delay and a failure, and look at each. With many, scroll to the end and narrow the viewport with `page.setViewportSize({ width: 360, height: 640 })`: nothing overlaps or runs off the side (`document.documentElement.scrollWidth <= document.documentElement.clientWidth`). Search for a text that matches nothing.

## UX-03

Delay the late content (data, images, banner) by a few seconds, read `await locator.boundingBox()` of the target and `window.scrollY` as soon as it shows, wait for the content, and read both again: they are equal. In Chromium, register `page.on('console', (message) => console.log(message.text()));`, which is how what the page logs reaches a script, and after the late content has arrived run:

```js
await page.evaluate(() => new PerformanceObserver((list) => list.getEntries().forEach((entry) => console.log(JSON.stringify({ value: entry.value, hadRecentInput: entry.hadRecentInput, moved: entry.sources.map((source) => source.node?.nodeName) })))).observe({ type: 'layout-shift', buffered: true }));
await page.waitForTimeout(500);
```

`buffered` includes the moves of the load: no line may have `hadRecentInput` false. It does not report every move, so keep the measured boxes as the proof. Also move the pointer onto the target and trigger a live update or a poll.

## UX-04

In each state, take a screenshot and count the controls with the main style; `await page.locator('.btn-primary:visible').count()` with the project's own class is at most 1. Press Enter in a form: it does the main action and not a destructive one.

## UX-05

Fail the request with 500, with no network, with 401, 403, 404 and with the validation error the server really sends. Read what the page shows each time. The text stays long enough to read, the field at fault is marked and has the focus or is scrolled into view, and a screen reader gets it (`role="alert"` or a live region). Then remove the route and do what the text says: it works.

## UX-06

Do the destructive action, press the undo, reload the page: the data is as before. Do it again, leave the view before pressing undo, and check what happened is what the page promised. For an action with no undo, check the confirmation names what will be lost, and that neither Escape nor a click outside it carries the action out; either may leave the confirmation open.

## UX-07

Fill every field, then in turn: fail the submit; press the browser's back and then forward (`page.goBack()`, `page.goForward()`); reload (`page.reload()`); open another route and return; expire the session and sign in again; narrow and widen the viewport. Enter the values with `fill` or by typing: a browser asks before leaving only after input into the page, not after a script set the values. Read the values with `await locator.inputValue()` and compare with what you typed.

For the reload, listen for the question first: with no listener Playwright accepts a `beforeunload` dialog, so nothing appears and the page reloads.

```js
const asked = [];
page.on('dialog', async (dialog) => {
  asked.push(dialog.type());
  await dialog.dismiss();
});
await page.reload({ timeout: 5000 }).catch(() => {});
```

Both ends pass: `asked` is empty and the values are there after the reload, or `asked` is `['beforeunload']` and, the reload being dismissed, they are still there. No question and empty fields is a fail, once you have seen it also after clicking a field and typing into it. Do the same for each other way out that loads a new page.
