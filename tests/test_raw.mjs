// Pruebas del contenido en crudo @@@ ... @@@ (sin escapar comillas ni saltos de línea).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const context = vm.createContext({ console, setTimeout, clearTimeout });
vm.runInContext(readFileSync(new URL('../content_scripts/utils.js', import.meta.url), 'utf8'), context);
const { WMB } = context;

const html = '<div class="panel">\n  <h1>Hola "mundo"</h1>\n  <script>const a = `x ${1}`; const b = {c: 1};</script>\n</div>';
const msg = '```json\n{"mcp_call":{"server":"f","name":"write_file","arguments":{"path":"C:/a/index.html","content":@@@\n' + html + '\n@@@}}}\n```';
let calls = WMB.extractMcpCalls(msg);
assert.equal(calls.length, 1);
assert.equal(calls[0].arguments.content, html);
assert.equal(calls[0].arguments.path, 'C:/a/index.html');

// Con comillas pegadas a los delimitadores y espacios
calls = WMB.extractMcpCalls('{"mcp_call":{"server":"f","name":"w","arguments":{"content":"@@@ hola "x" @@@"}}}');
assert.equal(calls[0].arguments.content, 'hola "x"');

// Dos bloques en la misma llamada (edit_file)
calls = WMB.extractMcpCalls('{"mcp_call":{"server":"f","name":"edit_file","arguments":{"edits":[{"oldText":@@@\n/*PARTE2*/\n@@@,"newText":@@@\n.a{color:red}\n/*PARTE3*/\n@@@}]}}}');
assert.equal(calls[0].arguments.edits[0].oldText, '/*PARTE2*/');
assert.equal(calls[0].arguments.edits[0].newText, '.a{color:red}\n/*PARTE3*/');

// Compatibilidad: JSON normal con comillas escapadas sigue funcionando
calls = WMB.extractMcpCalls('{"mcp_call":{"server":"f","name":"w","arguments":{"content":"a \\"b\\"\\nc"}}}');
assert.equal(calls[0].arguments.content, 'a "b"\nc');

// Mensaje cortado: @@@ sin cerrar → diagnóstico claro
assert.match(WMB.diagnoseMcpCall('{"mcp_call":{"server":"f","name":"w","arguments":{"content":@@@\n<div>'), /@@@ de cierre/);

// Tamaño de una llamada (se muestra en el panel de aprobación)
const size = WMB.sizeOfArguments({ path: 'a.txt', content: 'x\ny\nz', edits: [{ oldText: 'ab', newText: 'cd' }], n: 5 });
assert.equal(size.chars, 5 + 5 + 2 + 2);
assert.equal(size.lines, 3);
assert.deepEqual({ ...WMB.sizeOfArguments(undefined) }, { chars: 0, lines: 0 });
// Gemini: contenido «en crudo» escrito como cadena JSON de una línea → se decodifica
{
  const g = WMB.extractMcpCalls('@@@MCP\n{"server":"t","name":"terminal_enviar","arguments":{"archivo":"a.py","texto":"@@@\\nimport os\\nprint(\\"hola\\")\\nx = \\"C:\\\\\\\\tmp\\"\\n@@@"}}\n@@@FIN');
  assert.equal(g.length, 1);
  assert.equal(g[0].arguments.texto, 'import os\nprint("hola")\nx = "C:\\\\tmp"');
  // Crudo de verdad (con saltos reales) no se toca, aunque lleve «\n» escritos dentro
  const r = WMB.extractMcpCalls('{"mcp_call":{"server":"f","name":"w","arguments":{"content":@@@\nprint("a\\nb")\n@@@}}}');
  assert.equal(r[0].arguments.content, 'print("a\\nb")');
}
console.log('✔ test_raw: todo correcto');
