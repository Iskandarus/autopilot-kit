import { readLimits } from '../parallel/limits.mjs';
import { resetTexts } from '../relay/limits/format.mjs';

export async function reportLimits(service) {
  const { left, resets, low, thresholds, reason } = readLimits();
  const why = low.length > 0 ? low.join('; ') : reason ?? null;
  await service.reportLimits({ left, resets: resetTexts(resets, Date.now()), thresholds, reason: why ? why.slice(0, 500) : null }).catch(() => null);
}
