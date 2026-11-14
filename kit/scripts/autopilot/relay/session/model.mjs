// The model alias the relay may pass to its sessions with --model, and the line that says which model the Lead runs on.

const ALIAS = /^[A-Za-z0-9][A-Za-z0-9._\-[\]]*$/;

export function leadModelOf(argv) {
  const index = argv.indexOf('--lead-model');
  if (index === -1) return null;
  const value = argv[index + 1];
  if (typeof value !== 'string' || value.startsWith('--') || !ALIAS.test(value)) throw new Error('--lead-model takes a model alias.');
  return value;
}

export const modelArgs = (model) => (model ? ['--model', model] : []);

export const leadLabel = (model) => model ?? 'account default';

export const modelNote = (session, model) => `\n- relay: session ${session} runs its Lead on --lead-model ${model}, started by the owner\n`;
