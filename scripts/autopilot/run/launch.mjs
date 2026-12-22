// What a session knows of the program that hosts its run: the variable that program sets to its pid.

export const HOST_VARIABLE = 'AUTOPILOT_HOST';
export const RELAY_VARIABLE = 'AUTOPILOT_RELAY';

/** The pid the host of this run gave the session, or null in an editor chat. */
export const hostOfRun = (env = process.env) => env[HOST_VARIABLE] || null;

/** Why a session started by a host that sets only the variable of a kit older than v15 is refused, or null. */
export const relayOnlyRefusal = (env = process.env) => (env[RELAY_VARIABLE] && !env[HOST_VARIABLE] ? `Not started: ${RELAY_VARIABLE} is set and ${HOST_VARIABLE} is not. This kit reads only ${HOST_VARIABLE}, the name of the host's variable since v15: the host sets it, or the project stays on the v15 line.` : null);
