// The fake's REST of Projects for the project of the configuration, under users/<owner> or, with projectsOn = 'orgs', orgs/<owner>; the other answers 404, and projectsOn = null refuses both.
// Fields: Status 101, Agent 200 plus the number of field reads (a write with an older id is 422), Test on 103; the item of issue N is 500000 + N, its node_id the id GraphQL gives.
// The items hold the cards of the board and the model's extraItems ({number, repository, title}); the search q matches a number or a title as text; searchOmits names the cards the search leaves out; an archived card shows archived_at.

import { config } from '../../../../config/active.mjs';
import { httpError, json } from '../answers.mjs';

export const ITEM_BASE = 500000;
const PAGE = 100;
const ARCHIVED_AT = '2026-12-01T00:00:00Z';

const idsOf = (query) => (query.get('fields') ?? '').split(',').filter(Boolean).map(Number);
const named = (value) => ({ raw: value, html: value });

export default ({ model, board }) => {
  const itemOf = (number, { repository, title } = {}) => ({
    id: ITEM_BASE + number,
    node_id: `ITEM-${number}`,
    content_type: 'Issue',
    content: { number, title: title ?? model.issues[number]?.title ?? `Task ${number}`, html_url: `https://github.com/${repository ?? model.cardRepositories[number] ?? config().repository}/issues/${number}` },
    archived_at: model.archived.has(number) ? ARCHIVED_AT : null,
  });

  const shown = () => [
    ...model.extraItems.map((extra, at) => ({ ...itemOf(extra.number, extra), id: ITEM_BASE * 2 + at, node_id: `EXTRA-${at}` })),
    ...board.access.cards().filter((number) => !model.searchOmits.has(number)).map((number) => itemOf(number)),
  ];

  const valueOf = (kind, number) => {
    const name = board.access.valuesOf(kind).get(number);
    return name ? { id: board.access.optionId(kind, `AGENT-${model.agentFieldReads}`, name), name: named(name), description: named(''), color: 'GRAY' } : null;
  };

  const withFields = (number, ids) => ({
    ...itemOf(number),
    fields: ids.flatMap((id) => {
      const kind = board.access.restKind(id);
      return kind ? [{ id, name: board.access.NAMES[kind], data_type: 'single_select', value: valueOf(kind, number) }] : [];
    }),
  });

  const served = (kind, answer) => (model.projectsOn === kind ? answer() : httpError(404, 'Not Found'));

  return [
    ['GET', /^(users|orgs)\/[^/]+\/projectsV2\/\d+\/fields$/, ([, kind]) => served(kind, () => json(board.access.restFields()))],
    ['GET', /^(users|orgs)\/[^/]+\/projectsV2\/\d+\/items$/, ([, kind], { query }) => served(kind, () => {
      const wanted = (query.get('q') ?? '').toLowerCase();
      const found = shown().filter((item) => item.content.number !== undefined && (!wanted || `${item.content.number} ${item.content.title}`.toLowerCase().includes(wanted)));
      const size = Math.min(Number(query.get('per_page') ?? 30), PAGE);
      const from = (Number(query.get('page') ?? 1) - 1) * size;
      return json(found.slice(from, from + size));
    })],
    ['GET', /^(users|orgs)\/[^/]+\/projectsV2\/\d+\/items\/(\d+)$/, ([, kind, id], { query }) => served(kind, () => {
      model.cardReads += 1;
      return json(withFields(Number(id) - ITEM_BASE, idsOf(query)));
    })],
    ['PATCH', /^(users|orgs)\/[^/]+\/projectsV2\/\d+\/items\/(\d+)$/, ([, kind, id], { input }) => served(kind, () => {
      const { fields } = JSON.parse(input);
      const number = Number(id) - ITEM_BASE;
      for (const field of fields) {
        const refusal = board.access.restWrite(number, field);
        if (refusal) return refusal;
      }
      return json(withFields(number, fields.map((field) => field.id)));
    })],
  ];
};
