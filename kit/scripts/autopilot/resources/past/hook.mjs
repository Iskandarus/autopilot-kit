// The PreToolUse hook of a session's Bash and PowerShell calls: a heavy check of the configuration started past the queue leaves a `past` line in the machine's history; it prints nothing and always exits 0.

const STDIN_WAIT_MS = 5000;

/** The text of stdin, or null when it does not end within `waitMs`. */
function stdinText(waitMs) {
  return new Promise((resolve) => {
    const chunks = [];
    setTimeout(() => resolve(null), waitMs);
    process.stdin.on('data', (chunk) => chunks.push(chunk));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', () => resolve(null));
  });
}

try {
  const text = await stdinText(STDIN_WAIT_MS);
  const { recordPast } = await import('./record.mjs');
  if (text !== null) await recordPast(text);
} catch {}
process.exit(0);
