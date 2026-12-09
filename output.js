// Batches terminal lines into one DOM write and one layout per turn.
// Injected into the page via createPrinter.toString(), so it must not close over imports.

export function createPrinter(out) {
  let buf = [];
  let scheduled = false;
  function flush() {
    scheduled = false;
    if (!buf.length) return;
    const doc = out.ownerDocument;
    const frag = doc.createDocumentFragment();
    for (let i = 0; i < buf.length; i++) frag.appendChild(buf[i]);
    buf = [];
    out.appendChild(frag);
    out.scrollTop = out.scrollHeight;
  }
  function print(text, cls) {
    const d = out.ownerDocument.createElement('div');
    d.className = cls ? 'l ' + cls : 'l';
    d.textContent = text == null ? '' : String(text);
    buf.push(d);
    if (!scheduled) {
      scheduled = true;
      queueMicrotask(flush);
    }
    return d;
  }
  function clear() {
    buf = [];
    out.textContent = '';
  }
  return { print: print, flush: flush, clear: clear };
}
