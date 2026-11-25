export const SHARE_SCALE = 10;

const EPSILON = 1e-9;

export const round = (value, scale) => Math.round(value * scale + EPSILON) / scale;
