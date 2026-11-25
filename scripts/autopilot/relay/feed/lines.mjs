// Turns one line of a session stream into the lines the feed prints: the Lead's text, its tool calls (name and description only) and finished agents.

const AGENT_TOOLS = ['Agent', 'Task'];
const MCP_PREFIX = 'mcp__';

const oneLine = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

const isLead = (entry) => !entry.parent_tool_use_id && !entry.agent_id;

const isAgentCall = (block) => AGENT_TOOLS.includes(oneLine(block.name));

function toolLine(block) {
  const name = oneLine(block.name) || 'tool';
  const description = oneLine(block.input?.description);
  if (isAgentCall(block)) {
    const model = oneLine(block.input?.model);
    return { kind: 'agent', text: `agent: ${description || name}${model ? ` (${model})` : ''}` };
  }
  if (name.startsWith(MCP_PREFIX) || !description) return { kind: 'tool', text: name };
  return { kind: 'tool', text: `${name}: ${description}` };
}

function blockLines(block) {
  if (block?.type === 'text' && typeof block.text === 'string') {
    return block.text.split(/\r?\n/).map((text) => text.trimEnd()).filter((text) => text !== '').map((text) => ({ kind: 'text', text }));
  }
  if (block?.type === 'tool_use') return [toolLine(block)];
  return [];
}

function finishedLine(entry, description) {
  const status = oneLine(entry.status) || 'finished';
  return { kind: 'agent', text: `agent finished (${status}): ${description}` };
}

export function createLines() {
  const agentCalls = new Map();
  const remember = (blocks) => blocks.filter((block) => block?.type === 'tool_use' && isAgentCall(block) && typeof block.id === 'string').forEach((block) => agentCalls.set(block.id, oneLine(block.input?.description) || oneLine(block.name)));
  return function linesOf(entry) {
    if (entry?.type === 'assistant' && isLead(entry) && Array.isArray(entry.message?.content)) {
      remember(entry.message.content);
      return entry.message.content.flatMap(blockLines);
    }
    if (entry?.type === 'system' && entry.subtype === 'task_notification' && agentCalls.has(entry.tool_use_id)) return [finishedLine(entry, agentCalls.get(entry.tool_use_id))];
    return [];
  };
}
