// The board of the fake GitHub: its fields and cards behind gh project and gh api graphql. A rewrite of a field's options gives them new ids and drops the value of every card, as the real API does; the modes on the model are what else the API might do, and unarchiveRefusal refuses the unarchive of a card with its text.

import { config } from '../../../config/active.mjs';
import { httpError } from '../rest/answers.mjs';
import { fakeLinks } from './fake-links.mjs';
import { projectOf } from './fake-rows.mjs';

const ok = (stdout = '') => ({ ok: true, status: 0, timedOut: false, stdout, stderr: '' });
const json = (value) => ok(JSON.stringify(value));
const refused = (line, stdout = '') => ({ ok: false, status: 1, timedOut: false, stdout, stderr: `refused by the test: ${line}` });
const timedOut = () => ({ ok: false, status: null, timedOut: true, stdout: '', stderr: '' });

const STATUS_ID = 'STATUS';
const TEST_ON_ID = 'TEST-ON';
const TEST_ON_NAME = 'Test on';
export const LIMIT_OUT = 'API rate limit exceeded';
export const ARCHIVED_REST = 'This item is archived and cannot be updated';
export const ARCHIVED_GRAPHQL = 'The item is archived and cannot be updated (updateProjectV2ItemFieldValue)';
const NAMES = { status: 'Status', agent: 'Agent', testOn: TEST_ON_NAME };

const kindOf = (fieldId) => {
  if (fieldId === STATUS_ID) return 'status';
  return fieldId === TEST_ON_ID ? 'testOn' : 'agent';
};

export function fakeBoard(model, journal) {
  const valuesOf = (kind) => ({ status: model.board, agent: model.agents, testOn: model.testOn })[kind];
  const cards = () => [...new Set([...model.board.keys(), ...model.agents.keys(), ...model.testOn.keys()])].sort((a, b) => a - b);
  const generationTag = (kind) => (model.generation[kind] > 0 ? `@${model.generation[kind]}` : '');
  const prefixOf = (kind, fieldId) => ({ status: 'OPTION', agent: fieldId, testOn: TEST_ON_ID })[kind];
  const optionId = (kind, fieldId, name) => `${prefixOf(kind, fieldId)}${generationTag(kind)} ${name}`;

  function fieldView(kind, id) {
    return { name: NAMES[kind], id, options: model.options[kind].map((name) => ({ id: optionId(kind, id, name), name })) };
  }

  function clearValue(kind, number) {
    if (kind === 'status') model.board.set(number, '');
    else valuesOf(kind).delete(number);
  }

  function nameOfOption(kind, id) {
    const found = id.match(/^(\S+?)(?:@(\d+))? (.+)$/);
    if (!found || Number(found[2] ?? 0) !== model.generation[kind] || !model.options[kind].includes(found[3])) return null;
    return found[3];
  }

  function limitTrips(kind, viaRest) {
    if (viaRest) return Boolean(model.writesRefused);
    if (model.limitOut || model.writesRefused) return true;
    if (model.refuseRestoresFrom === null || model.generation[kind] === 0) return false;
    model.restoresSeen += 1;
    model.limitOut = model.restoresSeen >= model.refuseRestoresFrom;
    return model.limitOut;
  }

  /** Writes one value and answers false when the API refuses it. */
  function writeValue(kind, number, name, viaRest = false) {
    if (limitTrips(kind, viaRest)) return false;
    if (model.writesLost) return true;
    model.lagging[kind]?.values.delete(number);
    if (kind === 'status') model.board.set(number, name);
    else valuesOf(kind).set(number, name);
    journal.push(`${kind === 'status' ? 'board' : kind === 'agent' ? 'agent' : 'test on'} ${number} ${name}`);
    return true;
  }

  function itemEdit(rest) {
    const number = Number(rest[rest.indexOf('--id') + 1].replace('ITEM-', ''));
    const kind = kindOf(rest[rest.indexOf('--field-id') + 1]);
    if (model.archived.has(number)) return refused(ARCHIVED_GRAPHQL);
    if (rest.includes('--clear')) {
      clearValue(kind, number);
      journal.push(`${kind === 'agent' ? 'agent' : 'test on'} ${number} cleared`);
      return ok('');
    }
    const name = nameOfOption(kind, rest[rest.indexOf('--single-select-option-id') + 1]);
    if (!name) return refused('an option id that is no longer on the field');
    return writeValue(kind, number, name) ? ok('') : refused(LIMIT_OUT);
  }

  function fieldCreate(rest) {
    if (rest.some((arg) => /\s/.test(arg))) return refused('an argument with spaces, which the shell splits on Windows');
    const name = rest[rest.indexOf('--name') + 1];
    const options = rest[rest.indexOf('--single-select-options') + 1];
    model.agentField = true;
    model.options.agent = options.split(',');
    journal.push(`field created ${name} ${options}`);
    return ok('');
  }

  const listedCards = () => {
    const first = model.itemOrder.filter((number) => cards().includes(number));
    return [...first, ...cards().filter((number) => !first.includes(number))];
  };

  const issueItem = (number) => ({ id: `ITEM-${number}`, status: model.board.get(number) || undefined, agent: model.agents.get(number), content: { type: 'Issue', number, ...(model.issues[number]?.title ? { title: model.issues[number].title } : {}), ...(typeof model.issues[number]?.body === 'string' ? { body: model.issues[number].body } : {}), repository: model.cardRepositories[number] ?? config().repository } });
  const draftItem = (title) => ({ id: `DRAFT-${title}`, content: { type: 'DraftIssue', title } });

  function project([verb, ...rest]) {
    if (model.limitOut) return refused(LIMIT_OUT);
    if (verb === 'view') return json({ id: 'PROJECT' });
    if (verb === 'field-list') {
      model.agentFieldReads += 1;
      const fields = [fieldView('status', STATUS_ID)];
      if (model.agentField) fields.push(fieldView('agent', `AGENT-${model.agentFieldReads}`));
      if (model.testOnField) fields.push(fieldView('testOn', TEST_ON_ID));
      return json({ fields });
    }
    if (verb === 'field-create') return fieldCreate(rest);
    if (verb === 'item-list') {
      if (model.itemListRefusal) return refused(model.itemListRefusal);
      model.itemLists += 1;
      return json({ items: [...listedCards().map(issueItem), ...model.drafts.map(draftItem)] });
    }
    if (verb === 'item-add') return json({ id: `ITEM-${rest.at(-1).split('/').pop()}` });
    if (verb === 'item-edit') return itemEdit(rest);
    return refused(`project ${verb}`);
  }

  function ageLagging(kind) {
    const lagging = model.lagging[kind];
    if (!lagging) return;
    lagging.reads -= 1;
    if (lagging.reads < 0) model.lagging[kind] = null;
  }

  function shownValue(kind, id, number, query) {
    if (model.readShowsNoValues) return null;
    const lagging = model.lagging[kind]?.values.get(number);
    const name = lagging?.name ?? valuesOf(kind).get(number);
    if (!name) return null;
    const value = { name };
    if (query.includes('optionId') && model.readWithout !== 'optionId') value.optionId = lagging?.optionId ?? optionId(kind, id, name);
    return value;
  }

  function readField(query, { id, after }) {
    const kind = kindOf(id);
    if (!after) ageLagging(kind);
    const size = Number(query.match(/items\(first:(\d+)/)[1]);
    const all = model.readShowsNoCards ? [] : cards();
    const start = after ? all.indexOf(Number(after)) + 1 : 0;
    const page = all.slice(start, start + size);
    const nodes = page.map((number) => ({ id: `ITEM-${number}`, value: shownValue(kind, id, number, query) }));
    const options = model.options[kind].map((name) => ({ id: optionId(kind, id, name), name, color: 'BLUE', description: model.descriptions[kind][name] ?? '' }));
    const pageInfo = { hasNextPage: start + size < all.length, endCursor: page.length > 0 ? String(page.at(-1)) : null };
    const node = { options, project: { id: 'PROJECT', items: { nodes, pageInfo } } };
    if (model.readWithout === 'project') delete node.project;
    return json({ data: { ...(model.readWithout === 'rateLimit' ? {} : { rateLimit: model.rateLimit }), node } });
  }

  function currentValues(kind, fieldId) {
    return new Map(cards().flatMap((number) => {
      const name = valuesOf(kind).get(number);
      return name ? [[number, { name, optionId: optionId(kind, fieldId, name) }]] : [];
    }));
  }

  function rewrite({ f, o }) {
    if (model.rewriteRefused) return refused(LIMIT_OUT);
    const kind = kindOf(f);
    model.options[kind] = o.map((option) => option.name);
    model.descriptions[kind] = Object.fromEntries(o.map((option) => [option.name, option.description]));
    model.rewrites.push({ field: NAMES[kind], options: o });
    model.writeLog.push('rewrite');
    journal.push(`field rewritten ${NAMES[kind]}`);
    model.limitOut = model.cutAfterRewrite;
    if (model.rewriteKeepsAll) return json({ data: { updateProjectV2Field: { projectV2Field: { id: f } } } });
    if (model.clearingLagsReads > 0) model.lagging[kind] = { reads: model.clearingLagsReads, values: currentValues(kind, f) };
    model.generation[kind] += 1;
    for (const number of cards()) clearValue(kind, number);
    return json({ data: { updateProjectV2Field: { projectV2Field: { id: f } } } });
  }

  const batchSize = (variables) => Object.keys(variables).filter((name) => /^i\d+$/.test(name)).length;

  function restoreBatch(variables) {
    const kind = kindOf(variables.f);
    const size = batchSize(variables);
    if (size > model.batchRefusedOver) {
      model.writeLog.push(`refused ${size}`);
      return refused('the batch is too large');
    }
    const answerLost = size > model.batchTimesOutOver;
    const applied = answerLost ? model.batchTimesOutOver : size;
    const data = {};
    for (let index = 0; index < applied; index += 1) {
      const number = Number(variables[`i${index}`].replace('ITEM-', ''));
      const name = nameOfOption(kind, variables[`o${index}`]);
      if (!name || !writeValue(kind, number, name)) {
        data[`r${index}`] = null;
        model.writeLog.push(`cut ${size}`);
        return refused(LIMIT_OUT, JSON.stringify({ data, errors: [{ message: LIMIT_OUT }] }));
      }
      data[`r${index}`] = { clientMutationId: null };
    }
    model.writeLog.push(`${answerLost ? 'timed out' : 'batch'} ${size}`);
    return answerLost ? timedOut() : json({ data });
  }

  function createField({ n, o }) {
    const kind = n === TEST_ON_NAME ? 'testOn' : 'agent';
    if (kind === 'testOn') model.testOnField = true;
    else model.agentField = true;
    model.options[kind] = o.map((option) => option.name);
    model.descriptions[kind] = Object.fromEntries(o.map((option) => [option.name, option.description]));
    model.created.push({ field: n, options: o });
    journal.push(`field created ${n} ${model.options[kind].join(',')}`);
    return json({ data: { createProjectV2Field: { projectV2Field: { id: kind === 'testOn' ? TEST_ON_ID : 'AGENT-1' } } } });
  }

  function readItem(query, { id }) {
    if (model.itemReadRefusal) return refused(model.itemReadRefusal);
    const values = query.includes(`name:${JSON.stringify(NAMES.agent)}`) ? model.agents : model.testOn;
    const value = values.get(Number(id.replace('ITEM-', '')));
    return json({ data: { node: { value: value ? { name: value } : null } } });
  }

  const links = fakeLinks(model, journal);

  function unarchive({ item }) {
    if (model.unarchiveRefusal) return refused(model.unarchiveRefusal);
    const number = Number(item.replace('ITEM-', ''));
    model.archived.delete(number);
    journal.push(`card ${number} unarchived`);
    return json({ data: { unarchiveProjectV2Item: { item: { id: item } } } });
  }

  function graphql(input) {
    if (model.limitOut) return refused(LIMIT_OUT);
    const { query, variables } = JSON.parse(input);
    const linked = links(query, variables);
    if (linked) return linked;
    if (query.includes('unarchiveProjectV2Item(')) return unarchive(variables);
    if (query.includes('updateProjectV2Field(')) return rewrite(variables);
    if (query.includes('updateProjectV2ItemFieldValue(')) return restoreBatch(variables);
    if (query.includes('createProjectV2Field(')) return createField(variables);
    if (query.includes('... on ProjectV2Item{')) return readItem(query, variables);
    if (query.includes('... on ProjectV2SingleSelectField{options')) return readField(query, variables);
    return refused(`graphql ${query.slice(0, 40)}`);
  }

  function card(number) {
    model.cardReads += 1;
    model.graphqlCardReads += 1;
    if (model.limitOut) return refused(LIMIT_OUT);
    const own = cards().includes(number) ? [{ id: `ITEM-${number}`, isArchived: model.archived.has(number), project: projectOf(config().project.number, config().project.owner), fieldValueByName: model.board.get(number) ? { name: model.board.get(number) } : null }] : [];
    const foreign = (model.foreignCards[number] ?? []).map(({ project, status, owner = config().project.owner }) => ({ id: `OTHER-${number}-${owner}`, isArchived: false, project: projectOf(project, owner), fieldValueByName: { name: status } }));
    return json({ data: { repository: { issue: { projectItems: { nodes: [...foreign, ...own] } } } } });
  }

  const REST_IDS = { status: 101, testOn: 103 };
  const restId = (kind) => (kind === 'agent' ? 200 + model.agentFieldReads : REST_IDS[kind]);
  const restKind = (id) => ({ 101: 'status', 103: 'testOn' })[id] ?? (id >= 200 ? 'agent' : null);

  function restFields() {
    model.agentFieldReads += 1;
    const present = ['status', ...(model.agentField ? ['agent'] : []), ...(model.testOnField ? ['testOn'] : [])];
    return present.map((kind) => {
      const view = fieldView(kind, kind === 'agent' ? `AGENT-${model.agentFieldReads}` : kind === 'status' ? STATUS_ID : TEST_ON_ID);
      return { id: restId(kind), name: view.name, data_type: 'single_select', options: view.options.map(({ id, name }) => ({ id, name: { raw: name, html: name } })) };
    });
  }

  /** Writes one field of a card as a PATCH of a project item does; answers null, or the refusal as a REST call gives it. */
  function restWrite(number, { id, value }) {
    const kind = restKind(id);
    if (!kind || id !== restId(kind)) return httpError(422, 'Validation Failed');
    if (model.archived.has(number)) return httpError(422, ARCHIVED_REST);
    if (value === null) {
      if (model.writesRefused) return httpError(403, LIMIT_OUT);
      clearValue(kind, number);
      journal.push(`${kind === 'agent' ? 'agent' : 'test on'} ${number} cleared`);
      return null;
    }
    const name = typeof value === 'string' ? nameOfOption(kind, value) : null;
    if (!name) return httpError(422, 'Validation Failed');
    return writeValue(kind, number, name, true) ? null : httpError(403, LIMIT_OUT);
  }

  const access = { cards, valuesOf, optionId, restKind, restFields, restWrite, NAMES };

  return { project, graphql, card, access };
}
