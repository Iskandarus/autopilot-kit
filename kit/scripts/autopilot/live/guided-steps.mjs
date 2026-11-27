// The steps of the owner's sitting: the session each one opens, what the owner does, and whether the step ends the session.

import { projectName } from '../config/active.mjs';

const NAME = projectName();
const CLOSE_ALL = 'If Windows Terminal asks whether to close all tabs, choose to close.';
const ALIVE_OR_NOT = 'Type what the window did (closed, shows a message, still open) and press Enter: ';
const SLEEP_TURN = 'run the bash command sleep 90 and then say DONE';

const end = (id, title, lines, ask = ALIVE_OR_NOT) => ({ id, title, lines, ask, end: true, session: { name: `${NAME} spike ${id}`, exact: false } });

export const STEPS = [
  {
    id: '01-window',
    title: 'The window opens and the session starts',
    session: { name: `${NAME} spike 1`, exact: true },
    lines: [
      'A window opens (its tab may be titled "claude"). Watch it until it shows the answer READY.',
      'If it shows a dialog first (a sign-in, a folder trust question, the MCP server "roadmap"), write down what it says.',
      'For the MCP server "roadmap" choose "Continue without using this MCP server"; answer any other dialog the way that lets the session start.',
    ],
    ask: 'Type what dialogs you saw and what you chose (or "none"), then press Enter once READY shows: ',
  },
  {
    id: '01-listed',
    title: 'The session shows in the Claude app',
    lines: [
      'On the phone, open the Claude app and go to the list of Claude Code sessions.',
      `Wait until "${NAME} spike 1" appears there; keep refreshing the list if needed.`,
    ],
    ask: 'The moment it appears, type the name exactly as the app shows it and press Enter: ',
  },
  {
    id: '01-phone',
    title: 'A message typed on the phone',
    lines: [
      `Open "${NAME} spike 1" in the app and send the message: reply PONG`,
      'Wait until the answer PONG shows on the phone, then look at the window on this machine.',
    ],
    ask: 'Type whether the window showed the message and the answer (yes or no, and anything odd), then press Enter: ',
  },
  {
    id: '01-window-message',
    title: 'A message typed in the window',
    lines: [
      'Click into the window and type: reply PING',
      'Press Enter in the window and wait until the answer PING shows there, and look at the phone.',
    ],
    ask: 'Type whether the phone showed the message and the answer, then press Enter here: ',
    close: true,
  },
  end('05-close-window', 'An end by the owner: the window is closed', [
    'A new window opens and the session answers READY by itself; wait for it.',
    `Then close that window with its X button. ${CLOSE_ALL}`,
  ]),
  end('05-exit', 'An end by the owner: /exit', [
    'A new window opens and the session answers READY by itself; wait for it.',
    'Then click into the window, type /exit and press Enter there.',
  ]),
  end('05-ctrl-c', 'An end by the owner: Ctrl+C twice', [
    'A new window opens and the session answers READY by itself; wait for it.',
    'Then click into the window and press Ctrl+C twice, quickly.',
  ]),
  end('05-esc-turn', 'An end by the owner: Esc during a turn', [
    'A new window opens and the session answers READY by itself; wait for it.',
    `Click into the window, type: ${SLEEP_TURN}`,
    'Press Enter there, and as soon as the command is running, press Esc once in the window.',
  ]),
  end('05-phone-stop', 'An end by the owner: an interrupt from the phone', [
    'A new window opens and the session answers READY by itself; wait for it.',
    `On the phone, open "${NAME} spike 05-phone-stop" and send: ${SLEEP_TURN}`,
    'As soon as it is running, press the stop button in the app. Then look at the window.',
  ]),
  end('05-app-end', 'An end by the owner: whatever the app offers', [
    'A new window opens and the session answers READY by itself; wait for it.',
    `On the phone, open "${NAME} spike 05-app-end" and look for any way the app offers to end, stop, disconnect, archive or delete the session.`,
    'Use it if there is one. Then look at the window.',
  ], 'Type what you used in the app (or "none") and what the window did, then press Enter: '),
];
