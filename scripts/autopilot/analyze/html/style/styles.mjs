// The stylesheet of the HTML report, built for a phone first.

import { DONE } from './done.mjs';
import { LAYOUT } from './layout.mjs';
import { THEME } from './theme.mjs';
import { TIMELINE } from './timeline.mjs';

export const STYLE = [THEME, LAYOUT, TIMELINE, DONE].join('\n');
