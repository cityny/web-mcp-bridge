/**
 * venice.js — Adaptador para Venice (venice.ai: /chat, /chat/agent y /chat/classic).
 *
 * Comprobado en la web real (2026-12-24, Chrome del usuario por chrome-mcp): el cuadro es
 * `form textarea[aria-label="Chat message input"]` (hay otro textarea oculto de autoajuste: se descarta), el botón de enviar
 * `button[type="submit"][aria-label="Send message"]` y el adjunto `form input[type="file"]`. La app usa Chakra UI y el texto de
 * los mensajes va en bloques con clase `prose`; cada respuesta está en `div.assistant > div.assistant-content` (ojo: el
 * mensaje del usuario también usa `assistant-content`, pero sin `div.assistant` encima; comprobado en la web). Mientras genera NO hay botón de detener en el formulario: se usa la espera de texto estable de la
 * base. Respaldo: el bloque `prose` junto a cada botón «Regenerate». Si algo falla, ejecuta `tools/diagnostico-dom.js` en la
 * consola de venice.ai y añade el selector que salga.
 */
(() => {
  'use strict';
  const WMB = globalThis.WMB;

  /** Nombre visible de un botón (aria-label, title o texto). */
  const label = (b) => (b.getAttribute('aria-label') || b.getAttribute('title') || b.textContent || '').trim();
  const REGENERATE = /^(regenerate|regenerar|retry|reintentar)$/i;
  const PROSE = '[class*="prose" i]';

  class VeniceAdapter extends WMB.BaseAdapter {
    constructor() {
      super({
        id: 'venice',
        name: 'Venice',
        selectors: {
          composer: [
            'form textarea[aria-label="Chat message input"]',
            'textarea[aria-label="Chat message input"]',
            'form textarea:not([aria-hidden="true"]):not([tabindex="-1"])',
            'textarea:not([aria-hidden="true"]):not([tabindex="-1"])',
          ],
          sendButton: [
            'form button[aria-label="Send message"]:not([disabled])',
            'button[aria-label="Send message"]:not([disabled])',
            'form button[type="submit"]:not([disabled])',
          ],
          assistantMessages: [
            '.assistant .assistant-content ' + PROSE,
            '.assistant .assistant-content',
            '[data-message-author-role="assistant"] ' + PROSE,
            '[data-role="assistant"] ' + PROSE,
            '[class*="assistant" i] ' + PROSE,
          ],
          stopButton: [
            'form button[aria-label*="Stop" i]',
            'button[aria-label*="Stop" i]',
            'button[aria-label*="Detener" i]',
            'button[aria-label*="Cancel" i]',
          ],
          fileInput: ['form input[type="file"]', 'input[type="file"]'],
        },
      });
    }

    matches(hostname) {
      return hostname === 'venice.ai' || hostname === 'www.venice.ai';
    }

    /** Por selector; si no hay nada, el bloque `prose` más cercano a cada botón «Regenerate» (solo las respuestas lo tienen). */
    getAssistantMessages() {
      const own = super.getAssistantMessages().filter((el) => !el.closest('form'));
      if (own.length) return own.filter((el) => !own.some((o) => o !== el && el.contains(o)));
      const found = [];
      for (const b of document.querySelectorAll('button, [role="button"]')) {
        if (!REGENERATE.test(label(b))) continue;
        for (let node = b.parentElement, depth = 0; node && node !== document.body && depth < 8; node = node.parentElement, depth += 1) {
          const prose = [...node.querySelectorAll(PROSE)].filter((p) => !p.closest('form'));
          if (prose.length) { const last = prose[prose.length - 1]; if (!found.includes(last)) found.push(last); break; }
        }
      }
      return found;
    }
  }

  WMB.registerAdapter(new VeniceAdapter());
})();
