import assert from 'node:assert/strict';
import test from 'node:test';
import { agentTools, normalizeLlmStream } from './llm-stream.js';

function sse(events) {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(ctl) {
      for (const e of events) ctl.enqueue(enc.encode('data: ' + JSON.stringify(e) + '\n\n'));
      ctl.close();
    },
  });
}

async function frames(events) {
  const reader = normalizeLlmStream(sse(events)).getReader();
  const dec = new TextDecoder(); let buf = '', out = [];
  while (true) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value);
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const f = buf.slice(0, i); buf = buf.slice(i + 2);
      if (f.startsWith('data: ')) out.push(JSON.parse(f.slice(6)));
    }
  }
  return out;
}

test('openai deltas: reasoning, then a split tool call, then the tag', async () => {
  const out = await frames([
    { choices: [{ delta: { reasoning: 'read the file' } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'read' } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '{"path":' } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"a.js"}' } }] } }] },
    { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
  ]);
  assert.deepEqual(out[0], { thinking: 'read the file' });
  assert.equal(out[1].text, '\n<tool>{"name":"read","path":"a.js"}</tool>\n');
  assert.deepEqual(out.at(-1), { done: true });
});

test('native binding: top-level tool_calls, flat arguments, null finalize skipped', async () => {
  const out = await frames([
    { response: '' },
    { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'write' } }] },
    { tool_calls: [{ index: 0, function: { arguments: '{"path":"b.py","content":"print(1)"}' } }] },
    { tool_calls: [{ index: 0, id: null, type: null, function: { name: null, arguments: '' } }] },
  ]);
  const tool = out.find(f => f.text && f.text.includes('<tool>'));
  assert.equal(tool.text, '\n<tool>{"name":"write","path":"b.py","content":"print(1)"}</tool>\n');
});

test('native flat tool call and a digit chunk stay intact', async () => {
  const out = await frames([
    { response: 1 },
    { tool_calls: [{ name: 'run', arguments: { command: 'python3 main.py' } }] },
  ]);
  assert.equal(out[0].text, '1');
  assert.equal(out[1].text, '\n<tool>{"name":"run","command":"python3 main.py"}</tool>\n');
});

test('responses api function call channel', async () => {
  const out = await frames([
    { type: 'response.reasoning_text.delta', delta: 'call list' },
    { type: 'response.output_item.added', output_index: 0, item: { type: 'function_call', name: 'list', call_id: 'c9' } },
    { type: 'response.function_call_arguments.delta', output_index: 0, item_id: 'c9', delta: '{"path":"."}' },
    { type: 'response.completed' },
  ]);
  assert.deepEqual(out[0], { thinking: 'call list' });
  assert.equal(out[1].text, '\n<tool>{"name":"list","path":"."}</tool>\n');
});

test('a Takumi agent prompt gets tool definitions; a plain chat does not', () => {
  assert.equal(agentTools([{ role: 'user', content: 'hello' }], undefined).length, 0);
  const tools = agentTools([{ role: 'system', content: 'write <tool>{"name":"read","path":"a.js"}</tool>' }]);
  assert.ok(tools.some(t => t.function.name === 'read'));
  assert.ok(tools.some(t => t.function.name === 'run_python'));
  assert.equal(agentTools([], [{ type: 'function', function: { name: 'read' } }]).length, 1);
});

test('plain answer text is not wrapped as a tool', async () => {
  const out = await frames([{ response: 'hello' }, { choices: [{ delta: { content: ' there' } }] }]);
  assert.deepEqual(out.filter(f => f.text).map(f => f.text), ['hello', ' there']);
});
