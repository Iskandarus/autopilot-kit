// The limits of the service's own model of a question, and which of the texts ask sends are over them.

export const LIMITS = { option: 200, question: 3000, title: 300, issueTitle: 256 };

const lengthOf = (text) => [...(text ?? '').trim()].length;

const optionTexts = (option, index) => (typeof option === 'string'
  ? [[`option ${index + 1}`, option, LIMITS.option]]
  : [[`option ${index + 1}`, option.text, LIMITS.option], [`--ru-option ${index + 1}`, option.label, LIMITS.option]]);

/** Each text of `plan` over its limit, named with its length and the limit; `title` is the one of `--new`, null for an issue that exists. */
export function overLimits({ question, options, ruTitle, russian }, title) {
  const sent = [
    [russian ? '--ru-question' : 'the question', question, LIMITS.question],
    ...options.flatMap(optionTexts),
    ...(title === null ? [] : [['the title', title, LIMITS.issueTitle]]),
    ...(ruTitle === null ? [] : [['--ru-title', ruTitle, LIMITS.title]]),
  ];
  return sent.filter(([, text, limit]) => lengthOf(text) > limit).map(([name, text, limit]) => `${name} is ${lengthOf(text)} characters, the limit is ${limit}`);
}
