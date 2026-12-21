// The board commands each step of the sweep sends, as the fake gh recorded them: the card of a step through REST, the rest of the board through gh project and GraphQL.

const FIELDS = 'gh api --method GET users/example-owner/projectsV2/1/fields -F per_page=100';
const search = (issue) => `gh api --method GET users/example-owner/projectsV2/1/items -F q=${issue} -F per_page=100`;
const column = (issue, field = 101) => `gh api --method GET users/example-owner/projectsV2/1/items/${500000 + issue} -F fields=${field}`;
const patch = (issue) => `gh api --method PATCH users/example-owner/projectsV2/1/items/${500000 + issue} --input -`;

export const BOARD_BEFORE = {
  ask: [
    FIELDS,
    search(7012),
    column(7012),
    patch(7012),
  ],
  place: [
    'gh project item-list 1 --owner example-owner --format json --limit 2000',
  ],
  unplaced: [
    'gh project item-list 1 --owner example-owner --format json --limit 2000',
    'gh api graphql --input -',
    'gh api graphql --input -',
    'gh api graphql --input -',
  ],
  next: [
    'gh api graphql --input -',
    'gh api graphql --input -',
    'gh api graphql --input -',
  ],
  begin: [
    FIELDS,
    search(7012),
    column(7012),
    patch(7012),
    patch(7012),
  ],
  ready: [
    FIELDS,
    search(7012),
    column(7012),
    patch(7012),
  ],
  'event answer': [
    FIELDS,
    search(7012),
    column(7012),
    patch(7012),
    'gh api graphql --input -',
  ],
  'event send_back': [
    FIELDS,
    search(7012),
    column(7012),
    patch(7012),
    'gh api graphql --input -',
  ],
  'event note': [
    'gh api graphql --input -',
  ],
  'event merge': [
    FIELDS,
    search(7012),
    patch(7012),
    patch(7012),
  ],
  'test-on': [
    FIELDS,
    search(7012),
    patch(7012),
    FIELDS,
    search(7012),
    column(7012, 103),
  ],
  'ready --solo': [
    FIELDS,
    search(7012),
    column(7012),
    patch(7012),
  ],
  start: [
    'gh project view 1 --owner example-owner --format json',
    'gh project field-list 1 --owner example-owner --format json',
    'gh project field-list 1 --owner example-owner --format json',
    'gh project field-list 1 --owner example-owner --format json',
    'gh project field-list 1 --owner example-owner --format json',
    'gh project item-list 1 --owner example-owner --format json --limit 2000',
  ],
  push: [
    FIELDS,
    search(7455),
    column(7455),
    patch(7455),
  ],
  promoted: [],
  'done-here': [
    FIELDS,
    search(42),
    column(42),
    FIELDS,
    search(42),
    column(42),
    patch(42),
    patch(42),
  ],
};
