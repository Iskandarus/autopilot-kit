const SORT_KEYS = ['share', 'tokens', 'requests'];
const SESSION_HASH = /^#(s-[A-Za-z0-9]+)$/;

const numberOf = (value) => (Number.isFinite(value) ? value : 0);

export function agentsView(rows, { role = '', query = '', sort = '', dir = 'desc' } = {}) {
  const needle = String(query).trim().toLowerCase();
  const kept = rows.filter((row) => (role === '' || row.role === role)
    && (needle === '' || String(row.task).toLowerCase().includes(needle) || String(row.id).toLowerCase().includes(needle)));
  if (!SORT_KEYS.includes(sort)) return kept;
  const sign = dir === 'asc' ? 1 : -1;
  return [...kept].sort((a, b) => sign * (numberOf(a[sort]) - numberOf(b[sort])) || (String(a.id) < String(b.id) ? -1 : 1));
}

export function sessionsView(rows, { onlyHanded = false } = {}) {
  return onlyHanded ? rows.filter((row) => row.handed > 0) : rows;
}

export function sessionOfHash(hash) {
  const match = SESSION_HASH.exec(String(hash));
  return match ? match[1] : null;
}
