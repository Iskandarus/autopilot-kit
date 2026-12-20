// What a session knows of the program that hosts its run: the variable that program sets to its pid.

import { OLD_HOST_VARIABLE } from '../host/old-names.mjs';

export const HOST_VARIABLE = 'AUTOPILOT_HOST';

/** The pid the host of this run gave the session, or null in an editor chat. */
export const hostOfRun = (env = process.env) => env[HOST_VARIABLE] || env[OLD_HOST_VARIABLE] || null;
