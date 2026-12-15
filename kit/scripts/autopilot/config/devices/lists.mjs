// The tester groups and device check kinds the loader takes, the group each kind serves and the Test on values; the one place that names them.

export const GROUP = { DESKTOP: 'desktop', MOBILE: 'mobile', BROWSER: 'browser' };
export const KIND = { EMULATOR: 'emulator', BROWSER: 'browser', NONE: 'none' };

export const TESTER_GROUPS = [GROUP.DESKTOP, GROUP.MOBILE, GROUP.BROWSER];
export const DEVICE_KINDS = [KIND.EMULATOR, KIND.BROWSER, KIND.NONE];
export const KIND_GROUPS = { [KIND.EMULATOR]: [GROUP.MOBILE], [KIND.BROWSER]: [GROUP.BROWSER], [KIND.NONE]: [] };
export const TEST_ON_BY_GROUP = { [GROUP.DESKTOP]: 'Desktop', [GROUP.MOBILE]: 'Mobile', [GROUP.BROWSER]: 'Browser' };
export const BOTH_TEST_ON = 'Both';

export const unknownKindReason = () => `must be ${DEVICE_KINDS.slice(0, -1).join(', ')} or ${DEVICE_KINDS.at(-1)}`;
