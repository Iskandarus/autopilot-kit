// Where a run is expected to end sooner, this computer or the cloud, by the two queues and the usual times; the one rule of the gates and of the free runs.

/** Which of `here` and `cloud`, each `{ free, waitMs }`, is sooner as `{ to, by, aheadMs }`: the cloud past `limitMs` here, else the sooner end when both `times` are known, else the sooner start, the cloud at a tie. */
export function soonerPlace({ here, cloud, times: { hereMs, cloudMs }, limitMs }) {
  if (limitMs && hereMs !== null && hereMs >= limitMs) return { to: 'cloud', by: 'limit', aheadMs: Infinity };
  if (hereMs !== null && cloudMs !== null) {
    const ahead = cloud.waitMs + cloudMs - (here.waitMs + hereMs);
    return { to: ahead > 0 ? 'here' : 'cloud', by: 'end', aheadMs: Math.abs(ahead) };
  }
  const to = cloud.free || (!here.free && cloud.waitMs <= here.waitMs) ? 'cloud' : 'here';
  return { to, by: 'start', aheadMs: Math.abs(cloud.waitMs - here.waitMs) };
}
