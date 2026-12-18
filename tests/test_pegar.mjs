import assert from 'node:assert/strict';
import { parsePastedServers, splitCommandLine } from '../editor/pegar.js';

const CLICKUP = { command: 'npx', args: ['-y', 'mcp-remote', 'https://mcp.clickup.com/mcp'], port: 8812 };

// Fragmento tal como lo da la guía (con y sin coma final)
for (const text of [
  '"clickup-mcp": {\n  "command": "npx",\n  "args": ["-y", "mcp-remote", "https://mcp.clickup.com/mcp"],\n  "port": 8812\n}',
  '"clickup-mcp": {"command": "npx", "args": ["-y", "mcp-remote", "https://mcp.clickup.com/mcp"], "port": 8812},',
]) assert.deepEqual(parsePastedServers(text), [{ name: 'clickup-mcp', entry: CLICKUP }]);

// Objeto con llaves y con mcpServers (varios MCP de una vez)
assert.deepEqual(parsePastedServers(JSON.stringify({ mcpServers: { a: { command: 'x' }, b: { url: 'http://127.0.0.1:1/mcp' } } })).map((i) => i.name), ['a', 'b']);
assert.deepEqual(parsePastedServers(JSON.stringify({ 'clickup-mcp': CLICKUP })), [{ name: 'clickup-mcp', entry: CLICKUP }]);

// Entrada suelta: el nombre sale del campo «Nombre»
assert.deepEqual(parsePastedServers('{"command": "npx", "args": ["-y", "x"]}', 'mio'), [{ name: 'mio', entry: { command: 'npx', args: ['-y', 'x'] } }]);
assert.throws(() => parsePastedServers('{"command": "npx"}'), /Nombre/);

// Línea de comando y dirección
assert.deepEqual(parsePastedServers('npx -y mcp-remote https://mcp.clickup.com/mcp', 'clickup'), [{ name: 'clickup', entry: { command: 'npx', args: ['-y', 'mcp-remote', 'https://mcp.clickup.com/mcp'] } }]);
assert.deepEqual(parsePastedServers('https://mcp.clickup.com/mcp', 'clickup')[0].entry, { command: 'npx', args: ['-y', 'mcp-remote', 'https://mcp.clickup.com/mcp'] });
assert.deepEqual(parsePastedServers('http://127.0.0.1:8765/mcp', 'cad')[0].entry, { url: 'http://127.0.0.1:8765/mcp' });
assert.deepEqual(splitCommandLine('python "C:/con espacios/a.py" -v'), ['python', 'C:/con espacios/a.py', '-v']);

// Formato HTTP de otros clientes en Internet → mcp-remote, con cabeceras
assert.deepEqual(parsePastedServers('{"x": {"type": "http", "url": "https://h/mcp", "headers": {"Authorization": "Bearer t"}}}')[0].entry,
  { command: 'npx', args: ['-y', 'mcp-remote', 'https://h/mcp', '--header', 'Authorization:Bearer t'] });

// Rutas de Windows pegadas con barras sueltas
assert.deepEqual(parsePastedServers('"p": {"command": "C:\\Python314\\python.exe"}'.replace(/\\\\/g, '\\'))[0].entry, { command: 'C:/Python314/python.exe' });

// Errores claros
assert.throws(() => parsePastedServers(''), /Pega/);
assert.throws(() => parsePastedServers('{"a": 1'), /No se entiende/);
assert.throws(() => parsePastedServers('{"a": {"foo": 1}}'), /command/);

console.log('test_pegar: OK');
