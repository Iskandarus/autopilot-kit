const state = { role: '', query: '', sort: '', dir: 'desc', onlyHanded: false };
const groups = [...document.querySelectorAll('details.session, details.group')].map((node) => ({
  node,
  list: node.querySelector('.agents'),
  empty: node.querySelector('.agents-empty'),
  rows: [...node.querySelectorAll('.agent')].map((row) => ({
    node: row,
    id: row.dataset.id,
    role: row.dataset.role,
    task: row.dataset.task,
    tokens: Number(row.dataset.tokens),
    share: Number(row.dataset.share),
    requests: Number(row.dataset.requests),
  })),
}));

function apply() {
  const filtering = state.role !== '' || state.query !== '';
  const handed = new Set(sessionsView(groups.map((group) => ({ id: group.node.id, handed: Number(group.node.dataset.handed) })), state).map((row) => row.id));
  for (const group of groups) {
    const shown = agentsView(group.rows, state);
    for (const row of group.rows) row.node.hidden = true;
    for (const row of shown) {
      row.node.hidden = false;
      group.list.appendChild(row.node);
    }
    group.empty.hidden = shown.length > 0;
    group.node.hidden = !handed.has(group.node.id) || (filtering && shown.length === 0);
  }
}

function press(selector, value, current) {
  for (const button of document.querySelectorAll(selector)) button.setAttribute('aria-pressed', String(button.dataset.value === value && value === current));
}

function openFromHash() {
  const id = sessionOfHash(location.hash);
  const target = id === null ? null : document.getElementById(id);
  if (target !== null && target.tagName === 'DETAILS') target.open = true;
}

function chooseRole(value) {
  state.role = state.role === value ? '' : value;
  press('[data-filter="role"]', value, state.role);
  apply();
}

function chooseSort(value) {
  state.dir = state.sort === value && state.dir === 'desc' ? 'asc' : 'desc';
  state.sort = value;
  press('[data-filter="sort"]', value, state.sort);
  apply();
}

const controls = document.querySelector('.controls');
if (controls !== null) {
  controls.hidden = false;
  controls.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (button === null) return;
    if (button.dataset.filter === 'role') chooseRole(button.dataset.value);
    if (button.dataset.filter === 'sort') chooseSort(button.dataset.value);
    if (button.dataset.filter === 'handed') {
      state.onlyHanded = !state.onlyHanded;
      button.setAttribute('aria-pressed', String(state.onlyHanded));
      apply();
    }
    if (button.dataset.filter === 'expand') {
      const open = groups.some((group) => !group.node.open);
      for (const group of groups) group.node.open = open;
    }
  });
  controls.querySelector('input').addEventListener('input', (event) => {
    state.query = event.target.value;
    apply();
  });
}
window.addEventListener('hashchange', openFromHash);
openFromHash();
