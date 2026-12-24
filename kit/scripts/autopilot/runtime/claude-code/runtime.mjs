// Claude Code as a runtime of the kit.

import { leadContext } from './context.mjs';
import { planLimits } from './limits.mjs';

const SESSION_VARIABLE = 'CLAUDE_CODE_SESSION_ID';

export const claudeCode = {
  sessionVariable: SESSION_VARIABLE,
  sessionId: (env) => env[SESSION_VARIABLE],
  sessionContext: (mainFolder, session) => leadContext(mainFolder, session),
  planLimits,
};
