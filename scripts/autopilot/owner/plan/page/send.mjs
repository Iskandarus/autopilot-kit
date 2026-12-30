// The plan on its way to the bot: its page as one file with a caption, or the notices where the service takes no files.

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sendInOrder } from '../notices/send.mjs';

const REMOVAL = { recursive: true, force: true, maxRetries: 10, retryDelay: 50 };

/** 'sent', or 'missing' when the service takes no files; the page stands in a temp folder of its own only while it is sent. */
async function sendPage(service, { number, page, caption }) {
  if (!service) throw new Error('No service is connected.');
  const folder = await mkdtemp(join(tmpdir(), 'autopilot-plan-'));
  try {
    const file = join(folder, `plan-${number}.html`);
    await writeFile(file, page);
    return await service.sendFile(file, caption);
  } finally {
    await rm(folder, REMOVAL).catch(() => {});
  }
}

/** Sends the plan as its page, or in its `notices` when the service takes no files, and answers as `sendInOrder` does. */
export async function sendPlan(service, shown) {
  try {
    if (await sendPage(service, shown) !== 'missing') return { told: true };
  } catch (error) {
    return { told: false, toldReason: error.message, first: false, missed: "The plan's page did not reach the bot" };
  }
  return sendInOrder(service, shown.notices);
}
