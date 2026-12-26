// Reads the journal and history text for what names a task: worktrees, branches and the agent ids of a task's own lines.

import { normalFolder } from '../../runtime/paths.mjs';

const BEGIN_LINES = [/^- (\d+):.*\bbegin\s+(\S+)\s+\(([^)]+)\)/, /^- begin (\d+)\s+(\S+)\s+\(([^),]+)/];
const AGENT_IN_LINE = /^- \d+:\s+[A-Za-z][\w-]*\s+([A-Za-z0-9][\w-]{0,127})\s*\|/;
const AGENT_ID = /\ba[0-9a-f]{16}\b/g;

export const worktreeName = (path) => normalFolder(path).split('/').at(-1);
export const branchWorktreeName = (branch) => branch.replaceAll('/', '-').toLowerCase();
const looksLikePath = (text) => /[\\/]/.test(text);

export function parseSources(text) {
  const worktrees = [];
  const branches = [];
  const agents = new Map();
  let heading = null;
  const own = (name, issue) => worktrees.push({ name, issue });
  const ownBranch = (branch, issue) => {
    branches.push({ branch, issue });
    own(branchWorktreeName(branch), issue);
  };
  for (const line of text.split('\n')) {
    const task = line.match(/^### (\d+)\b/);
    if (task) {
      heading = Number(task[1]);
      continue;
    }
    if (/^## /.test(line)) heading = null;
    const begin = BEGIN_LINES.map((pattern) => line.match(pattern)).find(Boolean);
    if (begin) {
      const issue = Number(begin[1]);
      ownBranch(begin[2], issue);
      if (looksLikePath(begin[3])) own(worktreeName(begin[3].trim()), issue);
    }
    const listed = line.match(/^- (\d+):/);
    if (listed) {
      const ids = [...line.matchAll(AGENT_ID)].map((id) => id[0]);
      const shaped = line.match(AGENT_IN_LINE)?.[1];
      for (const id of shaped ? [shaped, ...ids] : ids) if (!agents.has(id)) agents.set(id, Number(listed[1]));
    }
    if (heading === null) continue;
    const worktree = line.match(/^- worktree:\s*(\S+)/);
    if (worktree && looksLikePath(worktree[1])) own(worktreeName(worktree[1]), heading);
    const branch = line.match(/^- branch:\s*(\S+)/);
    if (branch) ownBranch(branch[1], heading);
  }
  return { worktrees, branches, agents };
}
