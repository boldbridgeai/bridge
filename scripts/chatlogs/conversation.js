// The conversation a version is taken through (drive.mjs), and what its logs are then held against
// (compare.mjs): made-up words, each message and each answer different from every other.
//   does     'command' or 'edit': the step it takes before it answers
//   before   what happens in its terminal first: 'model' (switched), 'resume' (closed, and gone on
//            with), 'compact' (summed up), 'clear' (a new conversation begun)
export const TURNS = [
  { step: 'the first message', text: 'Say hello to the marigold team in one line.', reply: 'Hello, marigold team.' },
  { step: 'a shell command', does: 'command', text: 'Run the lantern check and say how it went.', command: 'echo lantern-ok', reply: 'The lantern check passed.' },
  { step: 'a file edit', does: 'edit', text: 'Allow five tries in the kettle settings.', file: 'kettle.txt', from: '"three tries"', to: '"five tries"', reply: 'The kettle settings allow five tries now.' },
  { step: 'a second message', text: 'Which tool did the walnut job need?', reply: 'The walnut job needed the small chisel.' },
  { step: 'a message after the model was switched', before: 'model', text: 'Name the harbour with the red crane.', reply: 'That is the northern harbour, with the red crane.' },
  { step: 'a message after resuming', before: 'resume', text: 'Go on with the violet list.', reply: 'The violet list has two lines left.' },
  { step: 'a message after /compact', before: 'compact', text: 'Is the pepper order in the violet list?', reply: 'Yes, the pepper order is the last line.' },
  { step: 'a message after /clear', before: 'clear', text: 'Start a new page about the copper gate.', reply: 'A new page, about the copper gate.' },
]
// (Its line is in quotes, which some keep their text in too: Chat's diff has to show them.)
export const FILE_BEFORE = 'name = kettle\n"three tries"\nwait = 20\n'
// What each step does in its terminal, in words.
export const BEFORE = { model: 'switching the model', resume: 'resuming', compact: '/compact', clear: '/clear' }
