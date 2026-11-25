// How an interactive session that exited without its closing line ended: by hand in its window, or killed or crashed.

const BY_HAND_CODES = [0, 129];

const byHandWhy = (code) => `it was ended by hand in its window (exit ${code})`;

const killedWhy = (code) => `it exited with code ${code} without its closing line`;

const endedByHand = ({ code }, { costStateAfterTurn }) => costStateAfterTurn || BY_HAND_CODES.includes(code);

export function endOfExit(exit, state) {
  const byHand = endedByHand(exit, state);
  return { byHand, why: byHand ? byHandWhy(exit.code) : killedWhy(exit.code) };
}
