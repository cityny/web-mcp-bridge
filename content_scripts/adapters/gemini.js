/**
 * gemini.js — Adaptador para Google Gemini (gemini.google.com).
 *
 * Diciembre de 2026: Gemini cambió su página. Las clases ahora son atómicas (generadas, cambian) y ya no existen
 * <model-response> ni <message-content>. Lo estable son los atributos de prueba:
 *   - respuesta de la IA: <section data-test-id="model-response" data-turn-status="settled">
 *     (mientras escribe, data-turn-status tiene otro valor → se usa para saber si sigue generando);
 *   - mensaje del usuario: <section data-test-id="user-query"> (no se lee);
 *   - cuadro de texto: div[data-test-id="prompt-input"] (editor Lexical, role=textbox).
 * Se mantienen los selectores antiguos detrás, por si la cuenta aún ve la versión anterior.
 */
(() => {
  'use strict';
  const WMB = globalThis.WMB;

  class GeminiAdapter extends WMB.BaseAdapter {
    constructor() {
      super({
        id: 'gemini',
        name: 'Gemini',
        selectors: {
          composer: [
            'div[data-test-id="prompt-input"][contenteditable="true"]',
            'rich-textarea .ql-editor[contenteditable="true"]',
            'div.ql-editor[contenteditable="true"]',
            'div[role="textbox"][contenteditable="true"]',
            'textarea',
          ],
          sendButton: [
            'button[data-test-id="send-button"]:not([disabled])',
            'button[data-testid="send-button"]:not([disabled])',
            'button.send-button:not(.stop)',
            'button[aria-label*="Send message" i]',
            'button[aria-label*="Enviar mensaje" i]',
            'button[aria-label*="Send" i]',
            'button[aria-label*="Enviar" i]',
          ],
          assistantMessages: [
            'section[data-test-id="model-response"]',
            'model-response message-content',
            'model-response',
            'message-content',
            '.model-response-text',
          ],
          stopButton: [
            'section[data-test-id="model-response"][data-turn-status]:not([data-turn-status="settled"])',
            'button[data-test-id="stop-button"]',
            'button[data-testid="stop-button"]',
            'button.send-button.stop',
            'button[aria-label*="Stop" i]',
            'button[aria-label*="Detener" i]',
            'button[aria-label*="Parar" i]',
          ],
        },
      });
    }

    matches(hostname) {
      return hostname === 'gemini.google.com';
    }
  }

  WMB.registerAdapter(new GeminiAdapter());
})();
