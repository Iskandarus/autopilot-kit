import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closingLine } from '../../../relay/session/run.mjs';

const line = (status, handedOver, agentsRunning = 0) => JSON.stringify({ status, handedOver, agentsRunning });
const DONE = { status: 'batch_done', handedOver: 4, agentsRunning: 0 };
const SUMMARY = 'The batch is done. Four tasks went to the owner.';

const accepted = {
  'first with a summary after it': [`${line('batch_done', 4)}\n\n${SUMMARY}\n`, DONE],
  'in the middle between two paragraphs': [`${SUMMARY}\n\n${line('batch_done', 4)}\n\nThe rest of the summary.`, DONE],
  last: [`${SUMMARY}\n${line('batch_done', 4)}`, DONE],
  'wrapped in single backticks': [`${SUMMARY}\n\`${line('batch_done', 4)}\`\nMore text.`, DONE],
  'indented': [`${SUMMARY}\n    ${line('batch_done', 4)}   \nMore text.`, DONE],
  'with CRLF line ends': [`${line('batch_done', 4)}\r\n${SUMMARY}\r\n`, DONE],
  'inside a fenced block': [`${SUMMARY}\n\`\`\`json\n${line('batch_done', 4)}\n\`\`\`\nMore text.`, DONE],
  'twice, the last one wins': [`${line('stopped', 0)}\n${SUMMARY}\n${line('batch_done', 4)}\nTail.`, DONE],
  'followed by a bare line that is not a closing line': [`${line('batch_done', 4)}\n{"status":"nope"}\n`, DONE],
  'with the status nothing_left': [`${SUMMARY}\n${line('nothing_left', 0)}`, { status: 'nothing_left', handedOver: 0, agentsRunning: 0 }],
  'with the status stopped': [`${line('stopped', 2)}\nTail.`, { status: 'stopped', handedOver: 2, agentsRunning: 0 }],
};

for (const [name, [text, expected]] of Object.entries(accepted)) {
  test(`TC-closing-line-anywhere-01 a closing line ${name} is returned`, () => {
    assert.deepEqual(closingLine(text), expected);
  });
}

const refused = {
  'in backticks in the middle of a sentence': `The closing line \`${line('batch_done', 4)}\` was not seen by the relay.`,
  'after sentence text on the same line': `Done: ${line('batch_done', 4)}`,
  'with the status finished': line('finished', 4),
  'with handedOver -1': line('batch_done', -1),
  'with handedOver 1.5': line('batch_done', 1.5),
  'with handedOver as a string': '{"status":"batch_done","handedOver":"4","agentsRunning":0}',
  'without agentsRunning': '{"status":"batch_done","handedOver":4}',
  'as a JSON array': `[${line('batch_done', 4)}]`,
  'as an empty object': '{}',
  'as empty text': '',
};

for (const [name, text] of Object.entries(refused)) {
  test(`TC-closing-line-anywhere-02 a closing line ${name} gives null`, () => {
    assert.equal(closingLine(text), null);
  });
}

test('TC-closing-line-anywhere-02 undefined text gives null', () => {
  assert.equal(closingLine(undefined), null);
});

test('TC-closing-line-anywhere-02 extra keys are accepted and agentsRunning above 0 is still returned', () => {
  assert.deepEqual(closingLine('{"status":"batch_done","handedOver":4,"agentsRunning":2,"note":"x"}'), { status: 'batch_done', handedOver: 4, agentsRunning: 2, note: 'x' });
});
