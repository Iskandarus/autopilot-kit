// What ask sends where: the English question and options go to the issue, the Russian ones to the bot as label and text pairs.

import { RECOMMENDED_RU } from '../service/texts.mjs';
import { overLimits } from './questions/limits.mjs';

export const QUESTION_OPTIONS = 4;
const RECOMMENDED = '(recommended)';

function refusal(reason) {
  return { refusal: `${reason} Nothing was posted. Call ask again with this fixed.` };
}

function russianRefusal({ options, ruQuestion, ruOptions }) {
  if (ruQuestion === null) return refusal('The Russian side is incomplete: --ru-question is missing.');
  if (ruOptions.length !== options.length) return refusal(`The Russian side is wrong: ${options.length} English options but ${ruOptions.length} --ru-option.`);
  if (options.length > 0 && !ruOptions[0].endsWith(RECOMMENDED_RU)) return refusal(`The Russian side is wrong: the first --ru-option is the recommended one and must end with "${RECOMMENDED_RU}".`);
  return null;
}

function planOf({ question, options, flags }) {
  if (options.length > 0 && !options[0].endsWith(RECOMMENDED)) {
    return refusal(`The English side is wrong: the first option is the one you recommend and must end with "${RECOMMENDED}".`);
  }
  const { ruQuestion, ruOptions, ruTitle } = flags;
  const russian = ruQuestion !== null || ruOptions.length > 0;
  if (!russian) return { question, options: options.slice(0, QUESTION_OPTIONS), ruTitle, russian };
  const refused = russianRefusal({ options, ruQuestion, ruOptions });
  if (refused) return refused;
  return {
    question: ruQuestion,
    options: ruOptions.slice(0, QUESTION_OPTIONS).map((label, index) => ({ label, text: options[index] })),
    ruTitle,
    russian,
  };
}

/** What the bot gets, or the `refusal` of a question it cannot take; `title` is the one of `--new`, null for an issue that exists. */
export function questionPlan({ title, ...asked }) {
  const plan = planOf(asked);
  if (plan.refusal) return plan;
  const over = overLimits(plan, title);
  return over.length > 0 ? refusal(`Too long for the service: ${over.join('; ')}.`) : plan;
}
