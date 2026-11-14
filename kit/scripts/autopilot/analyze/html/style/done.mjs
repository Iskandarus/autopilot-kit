// The styles of the done tables: a full-width table on a laptop, a card per task on a phone.

export const DONE = [
  'table.done{width:100%;min-width:0;table-layout:auto}.done th,.done td{white-space:normal;vertical-align:top}.done th{overflow-wrap:normal;color:var(--muted);font-size:.85rem;font-weight:600}',
  '.done td:first-child{width:45%}.done tr:target{outline:2px solid var(--link)}',
  '@media (max-width: 47.99rem){',
  '.done thead{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}',
  '.done tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.1rem .8rem;padding:.5rem 0;border-bottom:1px solid var(--line)}',
  '.done td{display:block;border:0;padding:.1rem 0;width:auto}.done td:first-child{grid-column:1/-1;width:auto;font-weight:600}',
  '.done td:not(:first-child)::before{content:attr(data-label) ": ";color:var(--muted)}}',
].join('\n');
