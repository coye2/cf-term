// gpt-oss will not emit a tool call unless the request declares the functions.
// Takumi asks for them in the prompt as <tool> tags and does not send a tools array.
export function agentTools(messages, given) {
  if (Array.isArray(given) && given.length) return given.slice(0, 20);
  const blob = (messages || []).map(m => String(m && m.content || '')).join('\n');
  if (!blob.includes('<tool>')) return [];
  const str = description => ({ type: 'string', description });
  const fn = (name, description, properties) => ({
    type: 'function',
    function: {
      name,
      description: description.slice(0, 500),
      parameters: { type: 'object', properties, additionalProperties: true },
    },
  });
  return [
    fn('run', 'Run a bash command on the Linux box.', { command: str('bash command'), cwd: str('working folder') }),
    fn('read', 'Read a text file.', { path: str('file path') }),
    fn('write', 'Write a whole file.', { path: str('file path'), content: str('the entire file') }),
    fn('list', 'List files in a folder.', { path: str('folder, optional') }),
    fn('search', 'Search the web.', { query: str('search query') }),
    fn('fetch', 'Read a public web page as text.', { url: str('https url') }),
    fn('run_python', 'Run Python for an on-device project.', { code: str('python source') }),
    fn('run_js', 'Run JavaScript in a sandbox.', { code: str('javascript source') }),
    fn('preview', 'Show the project HTML preview.', { html: str('optional html') }),
  ];
}

// Turn a Workers AI stream into data: {"text"|"thinking"} lines.
// gpt-oss (and the native AI binding) put tool calls on their own channel, not in the answer text.
// Takumi reads one shape: <tool>{"name":"...","path":"..."}</tool> inside a text frame.
export function normalizeLlmStream(stream) {
  const dec = new TextDecoder(), enc = new TextEncoder(); let buf = '';
  const calls = new Map();
  const frame = (obj) => enc.encode('data: ' + JSON.stringify(obj) + '\n\n');
  const flushCalls = ctl => {
    for (const c of calls.values()) {
      if (!c.name && !c.args) continue;
      let args = {}; try { args = c.args ? JSON.parse(c.args) : {}; } catch { args = { raw: c.args }; }
      if (args == null || typeof args !== 'object' || Array.isArray(args)) args = { value: args };
      const name = String(c.name || '').replace(/^functions?\./, '').replace(/^tools?\./, '');
      ctl.enqueue(frame({ text: '\n<tool>' + JSON.stringify({ name, ...args }) + '</tool>\n' }));
    }
    calls.clear();
  };
  const absorb = list => {
    for (const tc of list || []) {
      if (!tc || typeof tc !== 'object') continue;
      const fn = tc.function && typeof tc.function === 'object' ? tc.function : null;
      const name = (fn && fn.name) || tc.name || '';
      const argsRaw = fn && fn.arguments != null ? fn.arguments : tc.arguments;
      const empty = argsRaw == null || argsRaw === '';
      // The binding ends a call with a chunk of nulls. Skip it.
      if (!name && empty) continue;
      const k = tc.index != null ? tc.index : (tc.id || calls.size);
      const cur = calls.get(k) || { name: '', args: '' };
      if (name) cur.name = String(name);
      if (!empty) cur.args += typeof argsRaw === 'string' ? argsRaw : JSON.stringify(argsRaw);
      if (cur.name || cur.args) calls.set(k, cur);
    }
  };
  return stream.pipeThrough(new TransformStream({
    transform(chunk, ctl) {
      buf += dec.decode(chunk, { stream: true }); let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim(); if (!data || data === '[DONE]') continue;
        try {
          const j = JSON.parse(data);
          const choice = j.choices && j.choices[0];
          const d = choice && choice.delta;
          const message = choice && choice.message;
          // A bare number is a digit chunk ({"response": 1}). An object is a structured reply, not "[object Object]".
          let text = '', think = '';
          if (j.response != null && typeof j.response === 'object') {
            if (j.response.content != null) text = String(j.response.content);
            if (j.response.reasoning || j.response.reasoning_content) think = String(j.response.reasoning || j.response.reasoning_content);
          } else if (j.response != null) text = String(j.response);
          else if (d && d.content != null) text = String(d.content);
          else if (message && message.content != null) text = String(message.content);
          think = think || (d && (d.reasoning_content || d.reasoning)) || (choice && (choice.reasoning_content || choice.reasoning)) || j.reasoning_content || j.reasoning || '';
          if (j.type === 'response.output_text.delta') text += j.delta || '';
          if (j.type === 'response.reasoning_text.delta' || j.type === 'response.reasoning_summary_text.delta') think = String(think || '') + (j.delta || '');
          if (j.type === 'response.output_item.added' && j.item && j.item.type === 'function_call')
            absorb([{ index: j.output_index, id: j.item.call_id || j.item.id, name: j.item.name, arguments: j.item.arguments }]);
          if (j.type === 'response.function_call_arguments.delta')
            absorb([{ index: j.output_index, id: j.item_id, arguments: j.delta }]);
          absorb(d && d.tool_calls);
          if (d && d.function_call) absorb([d.function_call]);
          absorb(message && message.tool_calls);
          absorb(j.tool_calls);
          const done = (choice && choice.finish_reason) || j.type === 'response.completed';
          if (done && calls.size) flushCalls(ctl);
          if (think && text === '') ctl.enqueue(frame({ thinking: String(think) }));
          else if (text !== '') ctl.enqueue(frame({ text }));
          if (j.usage) ctl.enqueue(frame({ usage: j.usage }));
        } catch {}
      }
    },
    flush(ctl) {
      if (buf.trim()) {
        const line = buf.trim();
        if (line.startsWith('data:')) {
          try {
            const j = JSON.parse(line.slice(5).trim());
            absorb(j.tool_calls);
            const choice = j.choices && j.choices[0];
            absorb(choice && choice.delta && choice.delta.tool_calls);
          } catch {}
        }
      }
      if (calls.size) flushCalls(ctl);
      ctl.enqueue(frame({ done: true }));
    }
  }));
}
