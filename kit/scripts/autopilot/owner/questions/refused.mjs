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

/** The cause of a refusal in full: every entry of the answer, without the form errors of an option that has another error, or the message of the error when the answer has no such list. */
export function causeOf({ message, detail }) {
  if (!Array.isArray(detail) || detail.length === 0 || !detail.every(isEntry)) return message.replace(/\.$/, '');
  const explained = new Set(detail.filter((entry) => !isFormError(entry)).map(optionOf));
  explained.delete(undefined);
  const told = detail.filter((entry) => !isFormError(entry) || !explained.has(optionOf(entry)));
  return `${message.slice(0, message.indexOf(': '))}: ${told.map(entryLine).join('; ')}`.replace(/\.$/, '');
}
