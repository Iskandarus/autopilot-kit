// The fixture of the unplaced and place cases: a fake GitHub with a board and a fake service with a roadmap.

import { mainFolder } from '../../support/sandbox.mjs';
import { connect } from '../../../service/api.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

const FILES = '## Files / modules\n\n- `kit/scripts/autopilot/skill.mjs`\n';
const ONLY_SUBISSUES = '## Done when\n\n- All its sub-issues are closed.\n';
const NORMAL_CRITERIA = '## Done when\n\n- It works.\n- It is tested.\n';

export const BOARD = { 48: 'Todo', 49: 'Todo', 5: 'Backlog', 20: 'In progress', 30: 'Done' };
export const ORDER = [48, 49, 5, 20, 30];

export const BASE_ISSUES = () => ({ 48: { state: 'OPEN', labels: [], body: FILES }, 5: { state: 'OPEN', labels: ['on-hold', 'ops'] } });
export const BASE_BLOCKERS = { 49: [[48, 'open'], [7, 'closed']] };
export const BASE_PARENTS = { 49: 40 };

export const WIDER_BOARD = { ...BOARD, 90: 'Todo', 91: 'Todo', 93: 'Todo', 94: 'Todo', 96: 'Done' };
export const WIDER_ISSUES = () => ({
  ...BASE_ISSUES(),
  91: { state: 'CLOSED', labels: [] },
  93: { state: 'OPEN', labels: [], body: ONLY_SUBISSUES },
  94: { state: 'OPEN', labels: [], body: NORMAL_CRITERIA },
});

export const rowsOf = (numbers) => numbers.map((issue) => ({ issue, title: `Row ${issue}` }));

export async function setup({ rows, ...options }) {
  const journal = [];
  const service = await fakeService({ journal, rows: rowsOf(rows) });
  const github = fakeGitHub({ journal, ...options });
  const context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  return { service, github, journal, context };
}

export const boardWrites = (journal) => journal.filter((line) => /^(board|row|agent|label|comment|dependency)/.test(line));
