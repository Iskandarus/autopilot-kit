// What the configuration holds of a server over SSH: its host, the image its Docker has or pulls, and the sizes a container of it takes.

import { text } from '../../../../config/fields.mjs';

export const ACCOUNT_KEYS = ['host'];

const HOST = /^(?:[A-Za-z0-9_][\w.-]*@)?[A-Za-z0-9][\w.-]*[A-Za-z0-9]$/;
const IMAGE = /^(?:[a-z0-9][a-z0-9.-]*(?::\d{1,5})?\/)?[a-z0-9][a-z0-9._/-]*(?::\w[\w.-]{0,127}|@sha256:[0-9a-f]{64})$/;

const CPU_STEP = 256;
const LEAST_MEMORY = 128;

export const CPU_PROBLEM = `must be a multiple of ${CPU_STEP}, 1024 being one vCPU`;
export const MEMORY_PROBLEM = `must be a whole number of MiB of at least ${LEAST_MEMORY}`;

/** Whether `value` is a cpu size Docker takes as a plain decimal of cores. */
export const isCpu = (value) => Number.isSafeInteger(value) && value > 0 && value % CPU_STEP === 0;

export const isMemory = (value) => Number.isSafeInteger(value) && value >= LEAST_MEMORY;

/** The host `value` holds, a name ssh knows with a user before it or none, refused as a field of `at`. */
export const accountFields = ({ host }, at) => ({ host: text(host, `${at}.host`, HOST) });

export const imageField = ({ image }) => ({ image: text(image, 'remote.image', IMAGE) });
