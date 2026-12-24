// Claude Code as a runtime of the kit: which session it runs and the context of that session's latest request.

import { leadContext } from './context.mjs';

const SESSION_VARIABLE = 'CLAUDE_CODE_SESSION_ID';

export const claudeCode = {
  sessionVariable: SESSION_VARIABLE,
  sessionId: (env) => env[SESSION_VARIABLE],
  sessionContext: (mainFolder, session) => leadContext(mainFolder, session),
};
