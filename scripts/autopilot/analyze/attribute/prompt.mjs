// Finds the issue a subagent's first prompt names: "issue N", a pull request, a worktree, a branch, then a known "#N".

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

function worktreeIssue(prompt, worktrees) {
  const text = prompt.replaceAll('\\', '/').toLowerCase();
  const found = [...worktrees].find(([name]) => new RegExp(String.raw`(?<=/)${escape(name)}(?![\w-]|\.\w)`).test(text));
  return found?.[1].issue;
}

function branchIssue(prompt, branches) {
  const found = [...branches].find(([branch]) => new RegExp(String.raw`(?<![\w/-])${escape(branch)}(?![\w-])`).test(prompt));
  return found?.[1];
}

function pullIssue(prompt, pulls) {
  const pull = prompt.match(/\b(?:pull request|pr)\s+#?(\d+)\b/i);
  return pull ? pulls.get(Number(pull[1])) : undefined;
}

function hashIssue(prompt, known) {
  const bare = prompt.replace(/\b(?:pull request|pr)\s+#?\d+\b/gi, '');
  return [...bare.matchAll(/(?<![\w/])#(\d+)\b/g)].map((hash) => Number(hash[1])).find((number) => known.has(number));
}

export function promptIssue(prompt, { worktrees, branches, pulls, known }) {
  const issue = prompt.match(/\bissues?\s+#?(\d+)\b/i);
  if (issue) return Number(issue[1]);
  return pullIssue(prompt, pulls) ?? worktreeIssue(prompt, worktrees) ?? branchIssue(prompt, branches) ?? hashIssue(prompt, known);
}
