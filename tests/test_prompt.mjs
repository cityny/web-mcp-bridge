// Pruebas del generador del System Prompt.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const context = vm.createContext({ console, setTimeout, clearTimeout });
for (const file of ['utils.js', 'prompt_builder.js']) {
  vm.runInContext(readFileSync(new URL(`../content_scripts/${file}`, import.meta.url), 'utf8'), context);
}
const { WMB } = context;

const tools = [
  {
    server: 'demo', serverLabel: 'Demo', name: 'sumar', description: 'Suma\n dos   números.',
    inputSchema: {
      $schema: 'x', type: 'object', title: 'sumarArguments', required: ['a'],
      properties: { a: { type: 'number', title: 'A', description: 'Primer sumando' }, modo: { enum: ['x', 'y'] }, extra: { type: 'array', items: { type: 'string' }, default: [] } },
    },
  },
];
const prompt = WMB.buildSystemPrompt(tools);
assert.match(prompt, /### `demo` \(Demo\)/);
assert.match(prompt, /- sumar\(a: number, modo\?: "x"\|"y", extra\?: string\[\] = \[\]\): Suma dos números\./);
assert.ok(!prompt.includes('Primer sumando'), 'el detalle de cada parámetro no va en el catálogo: lo da `ayuda`');
assert.match(prompt, /"ayuda"/, 'el prompt explica cómo pedir la ficha completa');
assert.ok(!prompt.includes('$schema') && !prompt.includes('sumarArguments'), 'las herramientas van como firmas compactas, no como JSON Schema');
assert.match(prompt, /@@@MCP\n\{"server":"<servidor>","name":"<herramienta>","arguments":\{\}\}\n@@@FIN/, 'bloque de comando con marcadores de inicio y fin');
assert.doesNotMatch(prompt, /"mcp_call"/, 'el formato nuevo no usa mcp_call');
assert.ok(prompt.startsWith(`[WMB:${WMB.toolsSignature(tools)}]`), 'debe empezar con el marcador');
assert.match(prompt, /Tú no ejecutas nada/, 'se presenta como formato de salida que lee el puente');
assert.doesNotMatch(prompt, /SÍ tienes|No digas que no tienes acceso/, 'sin afirmar a la fuerza que tiene herramientas');
assert.match(prompt, /No afirmes nada del equipo/, 'regla anti-invención');
assert.ok(prompt.length < 1700, `el prompt base debe ser compacto (${prompt.length})`);
assert.match(prompt, /Máx\. ~3000 caracteres por bloque/, 'límite por defecto 4000 → partes de ~3000');
assert.match(WMB.buildSystemPrompt([], { maxChars: 8000 }), /Máx\. ~6000 caracteres por bloque/);
assert.match(prompt, /corrige solo la parte con el error/);
assert.notEqual(WMB.toolsSignature(tools), WMB.toolsSignature([]));
assert.match(WMB.buildSystemPrompt([]), /Ninguna acción disponible/);
{ // varias llamadas por mensaje: solo cambia el prompt si se activa
  const uno = WMB.buildSystemPrompt([]);
  assert.match(uno, /UNO por mensaje/); assert.doesNotMatch(uno, /4b\./);
  const tres = WMB.buildSystemPrompt([], { maxCalls: 3 });
  assert.match(tres, /1 a 3 por mensaje/); assert.match(tres, /4b\. Puedes escribir hasta 3 bloques/); assert.match(tres, /independientes/); assert.match(tres, /los siguientes no se ejecutan/);
  assert.ok(tres.length - uno.length < 520, `el aviso de varias llamadas debe ser corto (${tres.length - uno.length} caracteres)`);
  assert.equal(WMB.buildSystemPrompt([], { maxCalls: 1 }), uno);
}

// Por niveles: catálogo con la primera frase; guía y ficha completa con `wmb.ayuda`
assert.equal(WMB.firstSentence('Hace A. Luego B y C.'), 'Hace A.');
assert.equal(WMB.firstSentence('Sin punto final'), 'Sin punto final');
assert.ok(WMB.firstSentence('x'.repeat(500)).length <= 170);
assert.equal(WMB.firstSentence('Usa p. ej. esto. Luego otra.'), 'Usa p. ej. esto.', '«p. ej.» no corta la frase');
assert.equal(WMB.firstSentence('Busca un texto en los archivos (máx. 200 resultados). Más detalle.'), 'Busca un texto en los archivos (máx. 200 resultados).');
assert.equal(WMB.firstSentence('¿Hace algo? Sí. Otra.'), '¿Hace algo?');
assert.equal(WMB.firstSentence('Versión 1.2 estable. Otra.'), 'Versión 1.2 estable.');
assert.equal(WMB.firstSentence('Modifica entidades (por handle).\n\naccion:\n- "mover"'), 'Modifica entidades (por handle).', 'la frase puede seguir en minúscula');
assert.match(WMB.buildSystemPrompt(tools), /NO digas que no se puede/, 'la regla 6 manda pedir ayuda antes de rendirse');
const cad = [
  { server: 'autocad-mcp', name: 'panorama', description: 'EMPIEZA AQUÍ: qué hay y dónde. Devuelve capas, rejilla y textos con su celda.',
    serverInstructions: 'Control de AutoCAD. Empieza siempre con panorama y trabaja por zonas.',
    inputSchema: { type: 'object', properties: { zona: { type: 'array', description: 'Rectángulo [[x1,y1],[x2,y2]]' } } } },
  { server: 'autocad-mcp', name: 'lisp', description: 'Último recurso, solo expresiones cortas. Detalle muy largo que no debe ir al catálogo.',
    serverInstructions: 'Control de AutoCAD. Empieza siempre con panorama y trabaja por zonas.',
    inputSchema: { type: 'object', required: ['expresion'], properties: { expresion: { type: 'string', description: 'Código AutoLISP' } } } },
];
const catalogo = WMB.buildSystemPrompt(cad);
assert.match(catalogo, /Guía: Control de AutoCAD\. \(completa: ayuda "autocad-mcp"\)/);
assert.match(catalogo, /- lisp\(expresion: string\): Último recurso, solo expresiones cortas\./);
assert.ok(!catalogo.includes('Detalle muy largo') && !catalogo.includes('Código AutoLISP'));
// Firmas del catálogo compactas (sin «|null = null» en opcionales); la ficha conserva la firma completa
const capa = [{ server: 's', name: 'capa', description: 'Cambia una capa.', inputSchema: { type: 'object', required: ['nombre'],
  properties: { nombre: { type: 'string' }, color: { anyOf: [{ type: 'integer' }, { type: 'null' }], default: null }, activar: { type: 'boolean', default: false } } } }];
assert.match(WMB.buildSystemPrompt(capa), /- capa\(nombre: string, color\?: number, activar\?: boolean = false\): Cambia una capa\./);
assert.match(WMB.toolHelp(capa, 's', 'capa'), /color\?: integer\|null = null/);
const guia = WMB.toolHelp(cad, 'autocad-mcp');
assert.match(guia, /Empieza siempre con panorama y trabaja por zonas/);
assert.match(guia, /- lisp: Último recurso/);
const ficha = WMB.toolHelp(cad, 'AutoCAD_MCP', 'LISP');                       // sin distinguir mayúsculas ni guiones
assert.match(ficha, /Detalle muy largo/);
assert.match(ficha, /- expresion \(obligatorio\): string — Código AutoLISP/);
assert.match(WMB.toolHelp(cad, 'otro'), /Servidores: autocad-mcp/);
assert.match(WMB.toolHelp(cad, 'autocad-mcp', 'nada'), /Tiene: panorama, lisp/);
assert.match(WMB.helpOnError(cad, 'autocad-mcp', 'lisp'), /Ficha de autocad-mcp\.lisp/);
assert.equal(WMB.helpOnError(cad, 'autocad-mcp', 'nada'), '');

// Recordatorio de una línea para que la IA no olvide sus herramientas
const line = WMB.reminderLine([{ server: 'astrax_mcp' }, { server: 'astrax_mcp' }]);
assert.ok(!line.includes('\n') && line.length < 260, 'una sola línea corta');
assert.match(line, /Formato de pruebas activo \(astrax_mcp: 2\)/);
assert.match(line, /@@@MCP .* @@@FIN/);
assert.match(WMB.reminderLine([{ server: 's' }], 'result'), /Continúa la tarea/);
assert.ok(!line.includes('[WMB:'), 'no debe confundirse con el marcador de instrucciones');

// Índice por grupos: un servidor grande que declara `_meta.grupo` se describe por grupos; los nombres, no las firmas
const grandes = Array.from({ length: 14 }, (_, i) => ({
  server: 'cad', serverLabel: 'CAD', name: `herr${i}`, description: `Hace la cosa ${i}. ${'Detalle largo. '.repeat(20)}`,
  grupo: i < 5 ? 'consultar' : i < 10 ? 'editar' : 'archivos', nucleo: i === 0, serverInstructions: 'Control de CAD. Empieza con herr0.',
  inputSchema: { type: 'object', required: ['a'], properties: { a: { type: 'string' }, b: { type: 'number' } } },
}));
const indice = WMB.buildSystemPrompt(grandes);
assert.match(indice, /Grupos \(las firmas de un grupo: ayuda "cad" con "grupo"\):/);
assert.match(indice, /- consultar: herr1, herr2, herr3, herr4\n/, 'las del núcleo no se repiten en su grupo');
assert.match(indice, /- editar: herr5, herr6, herr7, herr8, herr9\n- archivos: herr10, herr11, herr12, herr13/);
assert.match(indice, /Más usadas:\n- herr0\(a: string, b\?: number\): Hace la cosa 0\./);
assert.ok(!indice.includes('herr7(') && !indice.includes('Hace la cosa 7'), 'del resto solo los nombres');
const plano = WMB.buildSystemPrompt(grandes.map(({ grupo, nucleo, ...r }) => r));
assert.ok(plano.includes('- herr7(a: string, b?: number): Hace la cosa 7.') && !plano.includes('Grupos ('), 'sin grupos se queda como siempre');
assert.ok(!WMB.buildSystemPrompt(grandes.slice(0, 5)).includes('Grupos ('), 'un servidor pequeño no usa índice aunque declare grupos');
const base0 = WMB.buildSystemPrompt([]).length;
assert.ok(indice.length - base0 < (plano.length - base0) * 0.6, `el catálogo por índice debe ahorrar mucho (${indice.length - base0} vs ${plano.length - base0})`);
const hg = WMB.toolHelp(grandes, 'cad', undefined, 'EDITAR');                    // sin distinguir mayúsculas
assert.match(hg, /# cad: grupo «editar»/);
assert.match(hg, /- herr5\(a: string, b\?: number\): Hace la cosa 5\./);
assert.ok(!hg.includes('herr0') && !hg.includes('herr10'));
assert.match(WMB.toolHelp(grandes, 'cad', undefined, 'nada'), /no tiene el grupo «nada»\. Grupos: consultar, editar, archivos/);
assert.match(WMB.toolHelp(grandes, 'cad'), /## Grupos\n- consultar \(5\): herr0, herr1, herr2, herr3, herr4\n- editar \(5\)/);
assert.match(WMB.toolHelp(grandes, 'cad', 'herr3'), /# cad\.herr3/, 'la ficha de una herramienta sigue funcionando');
assert.match(WMB.toolHelp(grandes.map(({ grupo, ...r }) => r), 'cad', undefined, 'x'), /no agrupa sus herramientas/);
console.log('✔ test_prompt: todo correcto');

// Notas del usuario por MCP (`instrucciones` en servers.json): enteras en el prompt y al principio de la guía
{
  const conNotas = [{ server: 'qet', name: 'a', description: 'Hace a.', inputSchema: {}, serverInstructions: 'Guía del MCP. Más.', serverNotes: 'Guarda antes de leer. Cuenta con qet_query.' }];
  const p = WMB.buildSystemPrompt(conNotas);
  assert.match(p, /Guía: Guía del MCP\. \(completa: ayuda "qet"\)\nNotas: Guarda antes de leer\. Cuenta con qet_query\./);
  assert.match(WMB.toolHelp(conNotas, 'qet'), /^# Guía de qet\nGuarda antes de leer\. Cuenta con qet_query\.\n\nGuía del MCP\. Más\./);
  assert.doesNotMatch(WMB.buildSystemPrompt(tools), /Notas:/, 'sin notas no hay línea');
}

// Etiqueta en mayúsculas como primera frase («LIVE MODE.»): se añade la siguiente para que diga qué hace
assert.equal(WMB.firstSentence('LIVE MODE. Ask the open window what is on screen. More.'), 'LIVE MODE. Ask the open window what is on screen.');
assert.equal(WMB.firstSentence('Hace A. Luego B y C.'), 'Hace A.', 'una frase normal corta no se alarga');

// Ayuda larga por partes y con búsqueda (ficha de una herramienta enorme, p. ej. qet_edit de QElectroTech)
{
  const ops = Array.from({ length: 250 }, (_, i) => `op_${i} takes folio and x${i}.`).join(' ') + ' add_conductor joins two terminals.';
  const enorme = [{ server: 'qet', name: 'qet_edit', description: 'Edit a project.', inputSchema: { type: 'object', required: ['operations'], properties: { operations: { type: 'array', description: ops } } } }];
  const p1 = WMB.toolHelp(enorme, 'qet', 'qet_edit', undefined, {}, );
  assert.ok(p1.length <= WMB.HELP_PAGE + 300, `la primera parte cabe (${p1.length})`);
  assert.match(p1, /\(Parte 1\/\d+\. Sigue con los mismos argumentos y "parte":2/);
  const total = Number(p1.match(/Parte 1\/(\d+)/)[1]);
  const ultima = WMB.toolHelp(enorme, 'qet', 'qet_edit', undefined, { parte: 99 });
  assert.match(ultima, new RegExp(`^# qet\\.qet_edit \\(parte ${total}/${total}\\)`), 'una parte fuera de rango da la última');
  assert.match(ultima, /add_conductor joins two terminals\./, 'el detalle del parámetro llega entero (antes se cortaba a 600)');
  const b = WMB.toolHelp(enorme, 'qet', 'qet_edit', undefined, { buscar: 'ADD_CONDUCTOR' });
  assert.match(b, /buscar «ADD_CONDUCTOR» \(1\)\n\nadd_conductor joins two terminals\./);
  assert.match(WMB.toolHelp(enorme, 'qet', 'qet_edit', undefined, { buscar: 'nada' }), /Nada con «nada»/);
  assert.doesNotMatch(WMB.toolHelp(cad, 'autocad-mcp', 'lisp'), /Parte 1/, 'una ficha corta no se pagina');
}
