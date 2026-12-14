// Whether the service refused what was sent to it, and what it names as the cause.

const PASSING = new Set([408, 429]);

/** Whether the same request is refused again: a 4xx answer, but for the ones that pass by themselves. */
export const isRefusal = ({ status }) => status >= 400 && status < 500 && !PASSING.has(status);

const isEntry = (entry) => Array.isArray(entry?.loc) && typeof entry.msg === 'string';
const isFormError = ({ type }) => String(type).endsWith('_type');
const optionOf = ({ loc: [, field, index] }) => (field === 'options' ? index : undefined);

function entryLine({ loc, msg }) {
  const field = (loc[0] === 'body' ? loc.slice(1) : loc).join('.');
  return field === '' ? msg : `${field}: ${msg}`;
}

const withoutInput = (key, value) => (key === 'input' ? undefined : value);
const onOneLine = (text) => text.replace(/\s+/g, ' ').trim().replace(/[.:]$/, '');

function listLine(detail) {
  if (!detail.every(isEntry)) return JSON.stringify(detail, withoutInput);
  const explained = new Set(detail.filter((entry) => !isFormError(entry)).map(optionOf));
  explained.delete(undefined);
  return detail.filter((entry) => !isFormError(entry) || !explained.has(optionOf(entry))).map(entryLine).join('; ');
}

/** The cause of a refusal on one line: the whole list of the answer, without its inputs and the form errors of an option that has another error, or the message of the error when there is no list. */
export function causeOf({ message, detail }) {
  if (!Array.isArray(detail) || detail.length === 0) return onOneLine(message);
  return onOneLine(`${message.slice(0, message.indexOf(': '))}: ${listLine(detail)}`);
}
