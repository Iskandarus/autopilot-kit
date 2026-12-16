import { stopFile } from '../service/state.mjs';

export function withStop({ stateDir }, value) {
  const stop = value.stop ?? (stateDir ? stopFile(stateDir) : null);
  return stop ? { ...value, stop } : value;
}
