/**
 * pegar.js — Interpreta un MCP pegado tal cual en «Añadir o editar MCP».
 *
 * Acepta lo que suelen dar las guías de cada servicio:
 *   • un fragmento   "clickup": { "command": "npx", "args": [...] }   (con o sin coma final)
 *   • un objeto      { "clickup": {...}, "otro": {...} }   o   { "mcpServers": {...} }
 *   • una entrada    { "command": "npx", "args": [...] }   (el nombre sale del campo «Nombre»)
 *   • una línea      npx -y mcp-remote https://mcp.clickup.com/mcp   (el nombre sale del campo «Nombre»)
 *   • una dirección  https://mcp.clickup.com/mcp   → en Internet se envuelve con mcp-remote (inicio de sesión
 *                    en el navegador); en 127.0.0.1/localhost queda como conexión HTTP directa.
 * Devuelve [{name, entry}] o lanza Error con un mensaje para el usuario.
 */

const VALID_ESCAPE = new Set(['"', '\\', '/', 'b', 'f', 'n', 'r', 't', 'u']);

/** Cambia por «/» las barras invertidas sueltas (rutas de Windows pegadas sin escapar). */
function fixLooseBackslashes(text) {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch !== '\\') { out += ch; continue; }
    if (next !== undefined && VALID_ESCAPE.has(next)) { out += ch + next; i += 1; continue; }
    out += '/';
  }
  return out;
}

function tryJson(text) {
  for (const candidate of [text, fixLooseBackslashes(text)]) {
    try { return JSON.parse(candidate); } catch { /* siguiente intento */ }
  }
  return undefined;
}

/** Parte una línea de comando respetando comillas: npx -y "C:/con espacios/x" → ['npx', '-y', 'C:/con espacios/x']. */
export function splitCommandLine(line) {
  const parts = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(line))) parts.push(m[1] ?? m[2] ?? m[3]);
  return parts;
}

/** Entrada para una dirección: local = HTTP directo; en Internet = mcp-remote (gestiona el inicio de sesión OAuth). */
export function entryForUrl(url) {
  let host;
  try { host = new URL(url).hostname; } catch { throw new Error('La dirección no es válida.'); }
  if (['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)) return { url };
  return { command: 'npx', args: ['-y', 'mcp-remote', url] };
}

const isEntry = (v) => v && typeof v === 'object' && !Array.isArray(v) && ('command' in v || 'url' in v);

function needName(name, what) {
  const n = String(name ?? '').trim();
  if (!n) throw new Error(`Lo pegado es ${what} sin nombre: escribe el nombre en «Nombre».`);
  return n;
}

export function parsePastedServers(text, fallbackName = '') {
  let raw = String(text ?? '').trim().replace(/,\s*$/, '');
  if (!raw) throw new Error('Pega el bloque del MCP.');

  // Línea de comando o dirección (no es JSON)
  if (!/^[{"\[]/.test(raw)) {
    if (raw.includes('\n')) throw new Error('Pega una sola línea de comando o un bloque JSON.');
    if (/^https?:\/\//i.test(raw)) return [{ name: needName(fallbackName, 'una dirección'), entry: entryForUrl(raw) }];
    const [command, ...args] = splitCommandLine(fixLooseBackslashes(raw));
    return [{ name: needName(fallbackName, 'un comando'), entry: { command, args } }];
  }

  let data = raw.startsWith('"') ? tryJson(`{${raw}}`) : tryJson(raw);
  if (data === undefined) throw new Error('No se entiende el bloque pegado: revisa comillas, llaves y comas.');

  if (Array.isArray(data?.servers)) {
    return data.servers.map((s) => {
      const { name, ...entry } = s ?? {};
      return { name: needName(name, 'un MCP de la lista'), entry };
    });
  }
  if (isEntry(data)) return [{ name: needName(fallbackName, 'una entrada'), entry: data }];
  const mapping = data && typeof data === 'object' && !Array.isArray(data) ? (data.mcpServers ?? data.servers ?? data) : null;
  const list = mapping && typeof mapping === 'object' ? Object.entries(mapping) : [];
  if (!list.length) throw new Error('No encontré ningún MCP en lo pegado.');
  return list.map(([name, entry]) => {
    if (!isEntry(entry)) throw new Error(`«${name}» no tiene "command" ni "url".`);
    // Formato de otros clientes: {"type": "http", "url": …} en Internet → también por mcp-remote
    if (!entry.command && entry.url && entryForUrl(entry.url).command) {
      const { url, type, headers, ...rest } = entry;
      const remote = entryForUrl(url);
      for (const [key, value] of Object.entries(headers ?? {})) remote.args.push('--header', `${key}:${value}`);
      return { name, entry: { ...rest, ...remote } };
    }
    return { name, entry };
  });
}
