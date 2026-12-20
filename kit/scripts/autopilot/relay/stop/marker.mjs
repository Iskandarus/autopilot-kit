// The mark a stop request or a stop on low plan limits leaves in .autopilot/: it holds the relay until it is started with --resume, or until the resumeAt of a limit stop.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { text } from '../../service/texts.mjs';
import { localTime } from '../../plan-limits/format.mjs';

export const MARKER_FILE = 'relay-stopped.json';

const markerPath = (stateDir) => join(stateDir, MARKER_FILE);

export function readMarker(stateDir) {
  const path = markerPath(stateDir);
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return { reason: 'a stop whose mark is not readable', at: null, told: false, cut: null };
  }
}

export function leaveMarker(stateDir, marker) {
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(markerPath(stateDir), JSON.stringify(marker));
}

export function clearMarker(stateDir) {
  rmSync(markerPath(stateDir), { force: true });
}

export const RESUME_COMMAND = 'node scripts/autopilot/relay.mjs --resume';

const shown = (at) => (Number.isNaN(Date.parse(at)) ? at : localTime(Date.parse(at)));

export async function heldByMarker({ stateDir, service, log }) {
  const marker = readMarker(stateDir);
  if (!marker) return false;
  log({ event: 'held', reason: marker.reason });
  if (marker.told) return true;
  const notice = await service.notify(text(marker.at ? 'relayHeldAt' : 'relayHeld', { reason: marker.reason, at: shown(marker.at), command: RESUME_COMMAND })).catch(() => null);
  if (notice === 'sent') leaveMarker(stateDir, { ...marker, told: true });
  return true;
}

export const pendingResume = (marker) => (Number.isFinite(marker?.resumeAt) ? marker.resumeAt : null);

export const cutOf = (marker) => (marker?.cut ? { cut: true, why: marker.cut } : null);
