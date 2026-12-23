/**
 * utils.js — Utilidades compartidas por todos los content scripts.
 * Define el espacio de nombres global `WMB` (Web MCP Bridge).
 */
(() => {
  'use strict';
  const WMB = (globalThis.WMB = globalThis.WMB || {});
  WMB.VERSION = '1.2.0';

  const nativeSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  /** Mensaje al service worker (nunca lanza excepción). */
  WMB.bg = async (message) => {
    try { return await globalThis.chrome?.runtime?.sendMessage(message); } catch { return null; }
  };

  /** ¿La pestaña está oculta, tapada por otra ventana o sin foco? Ahí Chrome/Brave frenan los temporizadores de la página. */
  WMB.isBackground = () => typeof document !== 'undefined' && (document.hidden || !document.hasFocus());

  // ───── Ritmo de envío: los chats limitan los mensajes muy seguidos («Messages too frequent») ─────

  /** Avisos de «demasiados mensajes» de los chats (inglés y español). */
  WMB.RATE_LIMIT_RE = /too frequent|too many (requests|messages)|try again later|rate.?limit|demasiad[oa]s? (mensajes|solicitudes|peticiones)|int[ée]ntalo (de nuevo )?m[áa]s tarde|vuelve a intentarlo m[áa]s tarde/i;

  /**
   * Milisegundos que hay que esperar antes del siguiente envío automático para respetar:
   * - entre `minSec` y `maxSec` segundos desde el último envío, a suerte dentro de ese rango (parece menos un robot; sin `maxSec`, fija);
   * - como mucho `perMin` envíos en los últimos 60 s (0 = sin límite).
   * @param {number[]} times instantes (ms) de los envíos anteriores
   */
  WMB.sendWait = (times, now, { minSec = 0, maxSec = 0, perMin = 0 } = {}, rand = Math.random) => {
    let wait = 0;
    const last = times.length ? Math.max(...times) : 0;
    const pausa = minSec + (Math.max(maxSec, minSec) - minSec) * rand();     // segundos, al azar dentro del rango
    if (pausa > 0 && last) wait = Math.max(wait, last + pausa * 1000 - now);
    if (perMin > 0) {
      const recent = times.filter((t) => now - t < 60_000).sort((a, b) => a - b);
      if (recent.length >= perMin) wait = Math.max(wait, recent[recent.length - perMin] + 60_000 - now + 500);
    }
    return Math.max(0, Math.round(wait));
  };

  /**
   * Pausa de «lectura» antes de pegar un resultado: 1–3 s al azar + algo más si el mensaje es largo (hasta 4 s).
   * Evita que el resultado aparezca en el chat al instante de terminar la IA.
   */
  WMB.readPause = (length, rand = Math.random) => Math.round(1000 + 2000 * rand() + Math.min(4000, Math.max(0, Number(length) || 0) * 0.4));

  /**
   * ¿La IA dice que no tiene acceso a las herramientas? Se mira el INICIO de la respuesta (donde suele negarlo) y,
   * en respuestas largas, cualquier frase que niegue «MCP/terminal/herramientas» (p. ej. «terminal-mcp no está disponible»).
   * No actúa si la respuesta ya trae una llamada `mcp_call`.
   */
  const DENIAL_HEAD = /no tengo (habilitad[ao]s?|acceso|(la )?capacidad|herramientas|permiso)|no (puedo|logro) (acceder|ejecutar|controlar|usar|invocar|llamar|ver tu|abrir)|no dispongo de|sin acceso (a|al) (equipo|terminal|herramientas)|i (don'?t|do not) have (access|tools|the ability)|i (can'?t|cannot|am unable to|'m unable to) (access|control|run|execute|use|call|see your)|(tools?|mcp)[^.\n]{0,60}(not available|unavailable|not enabled)/i;
  const DENIAL_ANYWHERE = /(terminal|mcp|herramientas?)[^.\n]{0,60}no (est[áa]n?|esta) (disponibles?|habilitad[ao]s?)|no tengo habilitada la ejecuci[óo]n|mcp[^.\n]{0,40}not available/i;
  WMB.isDenial = (text) => {
    const t = String(text ?? '');
    if (/\{\s*["“”']?mcp_call|@@@MCP\b/.test(t)) return false;
    return DENIAL_HEAD.test(t.slice(0, 700)) || DENIAL_ANYWHERE.test(t);
  };

  /**
   * Mensaje automático cuando la IA dice que no tiene acceso: no discute, solo pide el bloque de código
   * (insistir en «SÍ tienes acceso» hacía que el modelo se negara más). `attempt` se conserva por compatibilidad.
   */
  WMB.denialMessage = (tools, attempt = 1) => {
    const servers = [...new Set((tools ?? []).map((t) => t.server))].join(', ') || 'ninguno';
    return `[WMB] Responde solo con un bloque de código en este formato; el puente ejecuta el comando y te devuelve el resultado.\n`
      + `\`\`\`text\n${WMB.CALL_OPEN}\n{"server":"…","name":"…","arguments":{…}}\n${WMB.CALL_CLOSE}\n\`\`\`\n`
      + `Servidores: ${servers}.`;
  };

  /** Espera tras un aviso de «demasiados mensajes»: ~20 s, 40 s, 80 s… con un 30 % de azar. */
  WMB.backoffMs = (attempt, rand = Math.random) => Math.round(20_000 * 2 ** attempt * (1 + 0.3 * rand()));

  /**
   * Pausa que NO se congela en segundo plano: con la pestaña oculta, el temporizador lo cuenta el service worker
   * (los setTimeout de una pestaña oculta se frenan a 1 s y, tras 5 min, a 1 por minuto). Si falla, usa setTimeout.
   */
  WMB.sleep = async (ms) => {
    if (!WMB.isBackground() || !globalThis.chrome?.runtime?.sendMessage) return nativeSleep(ms);
    const started = Date.now();
    await Promise.race([
      WMB.bg({ type: 'SLEEP', ms }),
      nativeSleep(ms + 3000), // red de seguridad si el service worker no contesta
    ]);
    // Garantía: una pausa siempre dura (casi) lo pedido. Si el service worker contestó de golpe (extensión recargada,
    // error…) se completa con setTimeout, para que ningún bucle pueda girar sin freno y colgar la pestaña.
    const left = ms - (Date.now() - started);
    if (left > 20) await nativeSleep(left);
  };

  /** ¿Sigue viva la extensión para este content script? (tras recargarla, el script viejo queda huérfano). */
  WMB.extensionAlive = () => !globalThis.chrome?.runtime || Boolean(globalThis.chrome.runtime.id);

  /** Reintenta `fn` hasta que devuelva un valor «truthy» o venza el timeout. */
  WMB.waitFor = async (fn, { timeout = 3000, interval = 100 } = {}) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const value = fn();
      if (value) return value;
      await WMB.sleep(interval);
    }
    return fn() || null;
  };

  /** Hash rápido (djb2) para generar IDs de llamadas. */
  WMB.hash = (text) => {
    let h = 5381;
    for (let i = 0; i < text.length; i += 1) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  };

  // ───────────────────────── Selectores flexibles ─────────────────────────

  WMB.isVisible = (el) => Boolean(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));

  /** Primer elemento VISIBLE que coincida con cualquiera de los selectores (por orden de prioridad). */
  WMB.firstVisible = (selectors, root = document, { loose = false } = {}) => {
    for (const selector of selectors) {
      try {
        for (const el of root.querySelectorAll(selector)) if (WMB.isVisible(el)) return el;
      } catch { /* selector inválido: se ignora */ }
    }
    // Ventana minimizada o tapada: el navegador puede reportar tamaño 0; con `loose` se acepta el primer coincidente.
    if (loose) {
      for (const selector of selectors) {
        try { const el = root.querySelector(selector); if (el) return el; } catch { /* noop */ }
      }
    }
    return null;
  };

  WMB.exists = (selectors, root = document) => {
    for (const selector of selectors) {
      try { if (root.querySelector(selector)) return true; } catch { /* noop */ }
    }
    return false;
  };

  /** Todos los elementos del PRIMER selector que devuelva resultados. */
  WMB.allMatches = (selectors, root = document) => {
    for (const selector of selectors) {
      try {
        const found = Array.from(root.querySelectorAll(selector));
        if (found.length) return found;
      } catch { /* noop */ }
    }
    return [];
  };

  // ───────────────────────── Parser de llamadas MCP ─────────────────────────

  /** Devuelve el índice de la llave que cierra el objeto JSON que empieza en `start`, o -1. */
  function findBalancedEnd(text, start) {
    let depth = 0;
    let inString = false;
    for (let i = start; i < text.length; i += 1) {
      const ch = text[i];
      if (inString) {
        if (ch === '\\') i += 1;
        else if (ch === '"') inString = false;
      } else if (ch === '"') inString = true;
      else if (ch === '{') depth += 1;
      else if (ch === '}' && --depth === 0) return i;
    }
    return -1;
  }

  /** Arregla barras invertidas sueltas dentro de UN string JSON (contenido sin comillas). */
  function fixString(raw) {
    // Ruta de Windows (C:\...): todas las barras son separadores literales.
    if (/^[A-Za-z]:\\/.test(raw)) return raw.replace(/\\+/g, '\\\\');
    // Resto: duplica solo las barras que no forman un escape JSON válido.
    return raw.replace(/\\(["\\/bfnrt]|u[0-9a-fA-F]{4})|\\/g, (m, valid) => (valid ? m : '\\\\'));
  }

  /**
   * Repara barras invertidas que el Markdown del chat dejó sueltas dentro de los strings de un JSON
   * (p. ej. la IA escribe `C:\\Users` y el chat lo muestra como `C:\Users` → JSON inválido).
   */
  function repairBackslashes(text) {
    let out = '';
    let i = 0;
    while (i < text.length) {
      if (text[i] !== '"') { out += text[i]; i += 1; continue; }
      let j = i + 1;
      let raw = '';
      while (j < text.length && text[j] !== '"') {
        if (text[j] === '\\' && j + 1 < text.length) { raw += text[j] + text[j + 1]; j += 2; }
        else { raw += text[j]; j += 1; }
      }
      out += `"${fixString(raw)}"`;
      i = j + 1;
    }
    return out;
  }

  /**
   * Repara los descuidos de estructura más comunes de un modelo, sin inventar nada que falte (un bloque CORTADO sigue siendo ilegible y
   * nunca se ejecuta a medias): coma final antes de } o ], `True/False/None` de Python, cadenas con comillas simples y claves sin comillas.
   * Respeta el contenido de las cadenas con comillas dobles.
   */
  function repairStructure(text) {
    let out = '';
    let i = 0;
    let last = ''; // último carácter significativo ya emitido (fuera de cadenas)
    const n = text.length;
    while (i < n) {
      const ch = text[i];
      if (ch === '"') {
        let j = i + 1;
        while (j < n && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
        out += text.slice(i, j + 1);
        i = j + 1;
        last = '"';
      } else if (ch === "'") {
        let j = i + 1;
        let body = '';
        while (j < n && text[j] !== "'") {
          if (text[j] === '\\' && j + 1 < n) { body += text[j + 1] === "'" ? "'" : text[j] + text[j + 1]; j += 2; }
          else { body += text[j] === '"' ? '\\"' : text[j]; j += 1; }
        }
        out += `"${body}"`;
        i = j + 1;
        last = '"';
      } else if (ch === ',') {
        let j = i + 1;
        while (j < n && /\s/.test(text[j])) j += 1;
        if (text[j] === '}' || text[j] === ']') { i += 1; continue; } // coma final
        out += ch; i += 1; last = ',';
      } else if (/[A-Za-z_]/.test(ch)) {
        let j = i;
        while (j < n && /[A-Za-z0-9_]/.test(text[j])) j += 1;
        const word = text.slice(i, j);
        let k = j;
        while (k < n && /\s/.test(text[k])) k += 1;
        if (word === 'True') out += 'true';
        else if (word === 'False') out += 'false';
        else if (word === 'None') out += 'null';
        else if (text[k] === ':' && (last === '{' || last === ',')) out += `"${word}"`; // clave sin comillas
        else out += word;
        i = j; last = 'w';
      } else {
        out += ch; i += 1;
        if (!/\s/.test(ch)) last = ch;
      }
    }
    return out;
  }

  /** JSON.parse tolerante: si falla, reintenta con la estructura y las barras invertidas reparadas. */
  function parseLenient(json) {
    try { return JSON.parse(json); } catch { /* se intenta reparar */ }
    try { return JSON.parse(repairBackslashes(json)); } catch { /* sigue */ }
    const structured = repairStructure(json);
    try { return JSON.parse(structured); } catch { /* sigue */ }
    return JSON.parse(repairBackslashes(structured));
  }

  /**
   * Contenido en crudo: la IA escribe `"content":@@@ ...código... @@@` sin escapar nada y aquí se
   * convierte en una cadena JSON válida antes de leer la llamada. Tolera comillas pegadas a los @@@.
   */
  const RAW_BLOCK = /"?@@@[ \t]*\r?\n?([\s\S]*?)\r?\n?[ \t]*@@@"?/g;
  function expandRawBlocks(text) {
    return text.includes('@@@') ? text.replace(RAW_BLOCK, (match, body) => JSON.stringify(unescapeIfJson(body, match.startsWith('"')))) : text;
  }

  /**
   * Algunos modelos (Gemini) escriben el contenido «en crudo» igual como cadena JSON: "@@@\nimport x\n…@@@", todo en una
   * línea con \n, \" y \\ escritos. Tomado al pie de la letra, el archivo quedaba en una sola línea con «\n» de texto.
   * Si el bloque no tiene saltos de línea reales pero sí «\n» escritos (y va entre comillas o empieza por «\n»), se decodifica.
   */
  function unescapeIfJson(body, quoted) {
    if (/\n/.test(body) || !/\\n/.test(body) || !(quoted || body.startsWith('\\n'))) return body;
    const inner = body.replace(/^\\n/, '').replace(/\\n$/, '').replace(/\t/g, '\\t');
    try { return JSON.parse(`"${inner}"`); } catch { return body; }
  }

  /**
   * Bloque de comando: `@@@MCP` … `@@@FIN` con {"server","name","arguments"} dentro (también acepta {"mcp_call":{…}}).
   * Se lee ANTES de expandir los @@@ del contenido en crudo, que irían a parar al marcador de apertura.
   */
  WMB.CALL_OPEN = '@@@MCP';
  WMB.CALL_CLOSE = '@@@FIN';
  const ENVELOPE = /@@@MCP\b[^\n{]*\n?([\s\S]*?)@@@FIN\b/g;
  /** ¿El texto trae un intento de llamada (bloque de comando o {"mcp_call": …})? */
  const CALL_START = /@@@MCP\b|\{\s*["“”']?mcp_call["“”']?\s*:/;
  WMB.callStart = (text) => String(text ?? '').search(CALL_START);
  WMB.mentionsCall = (text) => /mcp_call|@@@MCP\b/.test(String(text ?? ''));

  /** {server, name, arguments} normalizado, o null si no es una llamada. */
  function normalizeCall(call) {
    if (!call || typeof call !== 'object' || typeof call.name !== 'string' || !call.name) return null;
    let args = call.arguments;
    if (args === undefined) { // sin «arguments»: los demás campos del objeto son los argumentos (el modelo olvidó el nivel)
      const rest = Object.fromEntries(Object.entries(call).filter(([k]) => !['server', 'name', 'arguments'].includes(k)));
      if (Object.keys(rest).length) args = rest;
    }
    if (typeof args === 'string') { try { args = JSON.parse(args); } catch { args = {}; } } // algunos modelos serializan los argumentos
    return {
      server: typeof call.server === 'string' ? call.server : null,
      name: call.name,
      arguments: args && typeof args === 'object' && !Array.isArray(args) ? args : {},
    };
  }

  /** Cuerpo de un bloque @@@MCP … @@@FIN → objeto de la llamada (lanza si el JSON no se puede leer). */
  function parseEnvelopeBody(body) {
    const text = expandRawBlocks(body).trim();
    const start = text.indexOf('{');
    if (start === -1) throw new Error('el bloque no contiene un objeto JSON {"server","name","arguments"}');
    const end = findBalancedEnd(text, start);
    if (end === -1) throw new Error('el bloque JSON no está cerrado (faltan llaves «}» o comillas sin cerrar)');
    const obj = parseLenient(text.slice(start, end + 1));
    return obj && typeof obj.mcp_call === 'object' ? obj.mcp_call : obj;
  }

  /** Lee los bloques @@@MCP … @@@FIN y devuelve las llamadas y el texto restante (sin esos bloques). */
  function scanEnvelopes(text) {
    const calls = [];
    const rest = text.replace(ENVELOPE, (_, body) => {
      try { const call = normalizeCall(parseEnvelopeBody(body)); if (call) calls.push(call); } catch { /* ilegible */ }
      return ' ';
    });
    return { calls, rest };
  }

  function scanCalls(text) {
    const calls = [];
    const marker = /["']?mcp_call["']?\s*:/g; // «mcp_call» con comillas dobles, simples o sin comillas
    let from = 0;
    for (;;) {
      marker.lastIndex = from;
      const found = marker.exec(text);
      if (!found) break;
      const at = found.index;
      from = at + found[0].length;
      const start = text.lastIndexOf('{', at);
      if (start === -1) continue;
      const end = findBalancedEnd(text, start);
      if (end === -1) continue;
      try {
        const call = normalizeCall(parseLenient(text.slice(start, end + 1))?.mcp_call);
        if (call) {
          calls.push(call);
          from = end + 1;
        }
      } catch { /* JSON incompleto o inválido */ }
    }
    return calls;
  }

  /**
   * Extrae del texto de un mensaje todas las llamadas `{"mcp_call": {...}}` válidas.
   * Tolera bloques de código, texto alrededor, espacios no estándar, comillas tipográficas y
   * barras invertidas sueltas (rutas de Windows que el Markdown del chat dejó sin escapar).
   * @returns {{server:string|null,name:string,arguments:object}[]}
   */
  WMB.extractMcpCalls = (rawText) => {
    const raw = String(rawText).replace(/[\u00a0\u200b\u2028\u2029]/g, ' ');
    const read = (t) => { const { calls, rest } = scanEnvelopes(t); return calls.concat(scanCalls(expandRawBlocks(rest))); };
    const calls = read(raw);
    if (calls.length || !WMB.mentionsCall(raw)) return calls;
    // Último recurso: algunos renderizadores convierten las comillas rectas en tipográficas (“ ”).
    return read(raw.replace(/[“”„‟″]/g, '"'));
  };

  /** Expuesto para tests y adaptadores. */
  WMB.repairJsonBackslashes = repairBackslashes;
  WMB.repairJsonStructure = repairStructure;

  /** Tamaño de los textos de una llamada: caracteres totales y líneas del texto más largo. */
  WMB.sizeOfArguments = (args) => {
    let chars = 0;
    let lines = 0;
    const walk = (v) => {
      if (typeof v === 'string') { chars += v.length; lines = Math.max(lines, v.split('\n').length); }
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(args);
    return { chars, lines };
  };

  /** Parte recomendada para un límite de bloque (deja margen para la ruta y el JSON). */
  WMB.chunkFor = (max) => (max > 0 ? Math.max(500, Math.floor((max * 0.75) / 100) * 100) : 3000);

  /** Herramientas activas que pueden escribir un archivo por partes: nombre con «append» o parámetro «anadir»/«append». */
  WMB.appendTools = (tools) => (tools ?? []).filter((t) => /append/i.test(t.name)
    || Object.keys(t.inputSchema?.properties ?? {}).some((k) => /^(anadir|añadir|append)$/i.test(k)));

  /**
   * Respuesta a un bloque más grande que el límite (no se ejecutó). Se adapta a los MCP activos: si alguno puede escribir
   * por partes, lo nombra (primero el del mismo servidor); si no, pide repartir el trabajo en varias llamadas más pequeñas.
   */
  WMB.tooLargeMessage = (size, max, tools = [], call = null) => {
    const chunk = WMB.chunkFor(max);
    const head = `Tu bloque lleva ${size} caracteres y el límite es ${max}: NO se ejecutó. `;
    const own = call?.server ?? null;
    const app = WMB.appendTools(tools).sort((a, b) => (b.server === own) - (a.server === own));
    const how = (t) => (/append/i.test(t.name)
      ? `${t.server}: write_file para la 1.ª parte y ${t.name} para las demás`
      : `${t.server}: ${t.name} con "archivo" (y "anadir": true desde la 2.ª parte)`);
    const lots = call?.name ? `divide el trabajo en varias llamadas más pequeñas a ${call.name} (por lotes de máx. ~${chunk} caracteres), una por mensaje`
      : `divide el trabajo en varias llamadas más pequeñas (máx. ~${chunk} caracteres cada una), una por mensaje`;
    const tail = ' Si algo falla, corrige solo la parte afectada.';
    if (!app.length) return head + lots[0].toUpperCase() + lots.slice(1) + '.' + tail;
    return head + `Si es código o contenido de un archivo, guárdalo por partes de máx. ~${chunk} caracteres, una por mensaje, en crudo entre @@@ y @@@ `
      + `(${[...new Set(app.map(how))].join('; ')}), y después ejecútalo o úsalo con un comando corto. Si son muchas operaciones, ${lots}.` + tail;
  };

  /** ¿El texto CONTIENE un intento de bloque {"mcp_call": …}? (no basta con mencionar la palabra) */
  const CALL_ATTEMPT = /\{\s*["“”']?mcp_call["“”']?\s*:/;

  /**
   * Si la IA escribió un bloque mcp_call que no se puede leer, explica por qué (para avisar al usuario y a la IA).
   * @returns {string|null} motivo, o null si no hay intento de llamada o si se lee bien
   */
  WMB.diagnoseMcpCall = (rawText) => {
    const plain = String(rawText ?? '').replace(/[\u00a0\u200b\u2028\u2029]/g, ' ');
    if (/@@@MCP\b/.test(plain)) {
      if (WMB.extractMcpCalls(plain).length) return null;
      const open = plain.search(/@@@MCP\b/);
      // Solo es un intento si tras @@@MCP viene el objeto ({ en la misma línea o en la siguiente). Gemini suele NOMBRAR el
      // marcador en una frase («no voy a reintentar el bloque `@@@MCP`…»): tomarlo por un comando roto disparaba los
      // reintentos automáticos y reforzaba su negativa a usar las herramientas.
      if (!/^[ \t]*(\r?\n[ \t]*)?(```\w*\s*)?\{/.test(plain.slice(open + 6))) return null;
      if (!/@@@FIN\b/.test(plain.slice(open))) return 'falta la línea @@@FIN que cierra el bloque de comando (el mensaje se cortó o quedó sin terminar)';
      const body = plain.slice(open).replace(/^@@@MCP\b[^\n{]*\n?/, '').split(/@@@FIN\b/)[0].replace(/[“”„‟″]/g, '"');
      try {
        const call = parseEnvelopeBody(body);
        if (!call || typeof call !== 'object') return 'dentro de @@@MCP … @@@FIN debe ir un objeto {"server","name","arguments"}';
        if (typeof call.name !== 'string' || !call.name) return 'falta «name» (el nombre de la herramienta)';
        return 'formato no reconocido';
      } catch (err) {
        return /no est|no contiene/.test(err.message) ? err.message : `JSON inválido: ${String(err.message).slice(0, 160)}`;
      }
    }
    const text = expandRawBlocks(plain);
    if (!CALL_ATTEMPT.test(text) || WMB.extractMcpCalls(text).length) return null;
    if ((text.match(/@@@/g) || []).length % 2) return 'falta el @@@ de cierre del contenido (el mensaje se cortó o quedó sin terminar)';
    const at = text.search(CALL_ATTEMPT);
    const end = findBalancedEnd(text, at);
    if (end === -1) return 'el bloque JSON no está cerrado (faltan llaves «}» o comillas sin cerrar)';
    const block = text.slice(at, end + 1).replace(/[“”„‟″]/g, '"');
    try {
      const call = parseLenient(block)?.mcp_call;
      if (!call || typeof call !== 'object') return '«mcp_call» debe ser un objeto {"server", "name", "arguments"}';
      if (typeof call.name !== 'string' || !call.name) return 'falta «name» (el nombre de la herramienta)';
      return 'formato no reconocido';
    } catch (err) {
      return `JSON inválido: ${String(err.message).slice(0, 160)}`;
    }
  };

  /** Bloques ilegibles de hasta este tamaño: el fallo es de formato (comillas, llaves), no de longitud. */
  const SHORT_BLOCK = 700;

  /**
   * Mensaje que se envía a la IA cuando su bloque mcp_call no se pudo leer.
   * Corto: explica el formato (no sirve trocear 200 caracteres). Largo o sin cerrar @@@: pide trozos.
   * @returns {string}
   */
  WMB.unreadableCallMessage = (problem, size, attempt, total, chunk) => {
    const head = `[MCP_RESULT status="error"]\nNo se pudo leer tu bloque de comando: ${problem}. No se ejecutó nada. `;
    const fmt = `Formato: en una caja de código, ${WMB.CALL_OPEN} / {"server":"…","name":"…","arguments":{…}} / ${WMB.CALL_CLOSE}, cada parte en su línea.\n[/MCP_RESULT]`;
    if (size <= SHORT_BLOCK && !/@@@/.test(problem)) {
      return head + `Tu bloque era corto (~${size} caracteres): el problema NO es el tamaño sino el formato (reintento ${attempt}/${total}). `
        + 'Escríbelo de nuevo en UNA línea y revisa: todas las llaves { } cerradas, comillas dobles internas escapadas (\\") y barras invertidas dobles (\\\\). '
        + 'No lo trocees ni uses write_file. Si llevaba código LISP o un comando, usa mejor la herramienta específica (dibujar, modificar, operar_seleccion…) en vez de lisp/comando. ' + fmt;
    }
    return head + `Tu bloque medía unos ${size} caracteres${size > 3500 ? ': es demasiado largo y el mensaje se corta' : ''}. `
      + `No lo repitas igual (reintento ${attempt}/${total}): divídelo en trozos de máx. ~${chunk} caracteres, UNA llamada por mensaje: write_file con el primer trozo y append_file con los siguientes (si no existe append_file: edit_file cambiando el marcador /*PARTE2*/ por el trozo siguiente + marcador nuevo). `
      + 'El contenido de archivos va en crudo entre @@@ y @@@ (sin escapar comillas ni saltos de línea). ' + fmt.replace('.\n[/MCP_RESULT]', '; usa / en las rutas.\n[/MCP_RESULT]');
  };

  // ───────────────────────── Resultados MCP (sin omitir nada) ─────────────────────────

  const EXT = {
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg',
    'audio/wav': 'wav', 'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'application/pdf': 'pdf', 'application/json': 'json', 'text/plain': 'txt',
  };
  const kb = (bytes) => `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const cleanB64 = (data) => String(data).replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
  const sameJson = (a, b) => { try { return JSON.stringify(JSON.parse(a)) === JSON.stringify(b); } catch { return false; } };

  /**
   * Convierte el resultado MCP (`content[]`) en partes de texto + archivos.
   * Texto, recursos y structuredContent van en línea; imágenes, audio y blobs se adjuntan como archivos.
   * @returns {{parts:(string|{file:object,label:string})[], files:{name:string,mime:string,b64:string,bytes:number}[]}}
   */
  WMB.parseResult = (result, base = 'resultado') => {
    const parts = [];
    const files = [];
    const attach = (data, mime, label) => {
      const mimeType = mime || 'application/octet-stream';
      const b64 = cleanB64(data);
      const ext = EXT[mimeType] ?? (mimeType.split('/')[1] ?? 'bin').split(/[+;]/)[0];
      const file = { name: `${base}_${files.length + 1}.${ext}`, mime: mimeType, b64, bytes: Math.floor((b64.length * 3) / 4) };
      files.push(file);
      parts.push({ file, label });
    };

    let textParts = 0;
    for (const item of result?.content ?? []) {
      if (item.type === 'text') { parts.push(item.text ?? ''); textParts += 1; }
      else if ((item.type === 'image' || item.type === 'audio') && typeof item.data === 'string') attach(item.data, item.mimeType, item.type === 'image' ? 'imagen' : 'audio');
      else if (item.type === 'resource' && item.resource) {
        const { uri = '', text, blob, mimeType } = item.resource;
        if (typeof text === 'string') parts.push(`[recurso ${uri}]\n${text}`);
        else if (typeof blob === 'string') attach(blob, mimeType, `recurso ${uri}`.trim());
        else parts.push(JSON.stringify(item));
      } else if (item.type === 'resource_link') {
        parts.push(`[enlace: ${[item.uri, item.name, item.description].filter(Boolean).join(' · ')}]`);
      } else parts.push(JSON.stringify(item)); // tipo desconocido: se conserva tal cual
    }
    const structured = result?.structuredContent;
    if (structured !== undefined && structured !== null) {
      // FastMCP envuelve el texto como {"result": "<mismo texto>"}: también es un duplicado (gasta el doble de tokens).
      const keys = structured && typeof structured === 'object' ? Object.keys(structured) : [];
      const wrapped = keys.length === 1 && keys[0] === 'result' && typeof structured.result === 'string' ? structured.result : null;
      // Algunos servidores (p. ej. server-filesystem con read_media_file) repiten en structuredContent el mismo
      // {content:[…]}: con una imagen eso son millones de caracteres de base64 que la IA no puede usar.
      const mirrored = keys.includes('content') && Array.isArray(structured.content)
        && JSON.stringify(structured.content) === JSON.stringify(result.content ?? []);
      const duplicated = mirrored || (result.content ?? []).some((c) => c.type === 'text'
        && (sameJson(c.text, structured) || (wrapped !== null && (c.text === wrapped || c.text?.trim() === wrapped.trim()))));
      if (!duplicated) parts.push(JSON.stringify(structured, null, 2));
    }
    return { parts, files, hasText: textParts > 0 };
  };

  /**
   * Reduce las imágenes grandes antes de adjuntarlas (fotos de móvil de 3-4 MB tardan en subir al chat y,
   * si el mensaje sale antes, la IA no ve la imagen). Lado mayor máx. `maxSide` px, JPEG calidad 0,85.
   * Solo toca la COPIA que se adjunta (el archivo del equipo no cambia). Si algo falla, deja la imagen como estaba.
   * @returns {Promise<number>} cuántas imágenes se redujeron
   */
  WMB.shrinkImages = async (files, { maxSide = 2000, maxBytes = 1_500_000, quality = 0.85 } = {}) => {
    if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') return 0;
    let n = 0;
    for (const f of files) {
      if (!f?.b64 || !/^image\/(jpeg|png|webp)$/.test(f.mime) || f.bytes <= maxBytes) continue;
      try {
        const bmp = await createImageBitmap(WMB.dom.fileFrom(f));
        const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
        const w = Math.max(1, Math.round(bmp.width * k));
        const h = Math.max(1, Math.round(bmp.height * k));
        const canvas = new OffscreenCanvas(w, h);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(bmp, 0, 0, w, h);
        bmp.close?.();
        const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
        if (blob.size >= f.bytes) continue;
        const buf = new Uint8Array(await blob.arrayBuffer());
        let bin = '';
        for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
        Object.assign(f, { b64: btoa(bin), bytes: blob.size, mime: 'image/jpeg', name: f.name.replace(/\.[^.]+$/, '.jpg') });
        n += 1;
      } catch { /* se adjunta tal cual */ }
    }
    return n;
  };

  /** Espera tras adjuntar: 1,5 s + 1 s por MB (la subida al chat debe terminar antes de enviar). */
  WMB.settleFor = (files) => 1500 + Math.round(files.reduce((s, f) => s + (f.overflow ? 0 : f.bytes || 0), 0) / 1_000_000) * 1000;

  /** Une las partes en texto; `attached` indica si los archivos llegaron adjuntos al chat. */
  WMB.renderParts = (parts, attached = true) => parts
    .map((p) => (typeof p === 'string' ? p
      : attached ? `[${p.label} adjunta a este mensaje: ${p.file.name} (${p.file.mime}, ${kb(p.file.bytes)})]`
        : `[${p.label} NO adjuntada (el navegador la descargó): ${p.file.name} (${p.file.mime}, ${kb(p.file.bytes)})]`))
    .join('\n');

  /** Mensaje que se escribe en el chat con el resultado de la herramienta. */
  WMB.formatToolResult = ({ server, name, status, text }) => `[MCP_RESULT server="${server}" tool="${name}" status="${status}"]\n${text ?? ''}\n[/MCP_RESULT]`;

  const PREVIEW_CHARS = 1500;

  /**
   * Plan de entrega de un resultado MCP SIN pérdida de información:
   *  - imágenes/audio/blobs → archivos adjuntos;
   *  - texto que supere `maxChars` → se adjunta COMPLETO como .txt y en línea queda un extracto.
   * Si el adjunto falla, `build(false)` deja TODO el texto en línea.
   * @returns {{files:object[], build:(attached:boolean)=>string}}
   */
  WMB.planResult = (result, { server, name, status, maxChars = 12000, tag = '' }) => {
    const base = `${tag}${server}_${name}`.replace(/[^\w.-]+/g, '_').slice(0, 40);
    const { parts, files } = WMB.parseResult(result, base);
    const full = WMB.renderParts(parts, true);
    let overflow = null;
    if (full.length > maxChars) {
      overflow = { name: `${base}_completo.txt`, mime: 'text/plain', text: full, bytes: full.length, overflow: true };
      files.push(overflow);
    }
    const build = (attached) => {
      let text = WMB.renderParts(parts, attached);
      if (overflow && attached) {
        text = `${text.slice(0, PREVIEW_CHARS)}\n…\n[resultado de ${full.length} caracteres: contenido COMPLETO en el archivo adjunto ${overflow.name}]`;
      }
      return WMB.formatToolResult({ server, name, status, text });
    };
    return { files, build };
  };

  // ───────────────────────── Escritura en el cuadro de texto ─────────────────────────

  const dom = (WMB.dom = {});

  dom.getText = (el) => ('value' in el ? el.value : (el.innerText || el.textContent || ''));

  /** Construye un `File` a partir de `{name, mime, b64}` o `{name, mime, text}`. */
  dom.fileFrom = ({ name, mime, b64, text }) => {
    if (b64 === undefined) return new File([text ?? ''], name, { type: mime });
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], name, { type: mime });
  };

  /** Descarga un archivo (último recurso cuando no se puede adjuntar al chat: así nada se pierde). */
  dom.download = (file) => {
    const url = URL.createObjectURL(file);
    const link = Object.assign(document.createElement('a'), { href: url, download: file.name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  /**
   * Escribe texto en un <textarea> o en un editor contenteditable (ProseMirror, Quill, Lexical…)
   * de forma que el framework de la página detecte el cambio.
   * Estrategia: execCommand → evento paste → asignación directa.
   */
  dom.setText = async (el, text, { append = true } = {}) => {
    el.focus();

    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      const previous = append ? el.value : '';
      setter.call(el, previous ? `${previous}\n\n${text}` : text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.setSelectionRange?.(el.value.length, el.value.length);
      return true;
    }

    const selection = getSelection();
    const selectAll = () => {
      const range = document.createRange();
      range.selectNodeContents(el);
      if (append) range.collapse(false);
      selection.removeAllRanges();
      selection.addRange(range);
    };

    selectAll();
    if (!append) document.execCommand('delete');
    const hadText = dom.getText(el).trim().length > 0;
    const before = dom.getText(el).length;

    if (append && hadText) {
      document.execCommand('insertLineBreak');
      document.execCommand('insertLineBreak');
    }
    text.split('\n').forEach((line, i) => {
      if (i > 0) document.execCommand('insertLineBreak');
      if (line) document.execCommand('insertText', false, line);
    });
    await WMB.sleep(50);
    if (dom.getText(el).length > before) return true;

    // Fallback 1: simular un «pegar»
    try {
      const data = new DataTransfer();
      data.setData('text/plain', text);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      await WMB.sleep(80);
      if (dom.getText(el).length > before) return true;
    } catch { /* noop */ }

    // Fallback 2: asignación directa
    el.textContent = append && hadText ? `${dom.getText(el)}\n\n${text}` : text;
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    return dom.getText(el).length > before;
  };
})();
