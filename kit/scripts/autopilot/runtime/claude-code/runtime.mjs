// Claude Code as a runtime of the kit.

import { leadContext } from './context.mjs';
import { planLimits } from './limits.mjs';
import { lastActivity, sessionFiles } from './session.mjs';
import { usage } from './transcripts/usage.mjs';

const SESSION_VARIABLE = 'CLAUDE_CODE_SESSION_ID';

const TIER_MODELS = Object.freeze({
  light: Object.freeze({ model: 'haiku', effort: 'low' }),
  main: Object.freeze({ model: 'sonnet', effort: 'medium' }),
  strong: Object.freeze({ model: 'opus', effort: 'high' }),
});

export const claudeCode = {
  sessionVariable: SESSION_VARIABLE,
  sessionId: (env) => env[SESSION_VARIABLE],
  sessionContext: (mainFolder, session) => leadContext(mainFolder, session),
  lastActivity,
  planLimits,
  usage,
  sessionFiles,
  tiers: TIER_MODELS,
};
