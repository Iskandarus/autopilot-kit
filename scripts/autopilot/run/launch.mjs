// What the steps of a session share with the script that starts it: the variable that marks such a session and the batch word of its prompt.

export const RELAY_ENV = 'AUTOPILOT_RELAY';

export const batchWord = (batch) => (batch ? ` batch=${batch}` : '');
