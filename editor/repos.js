/**
 * repos.js — Añadir y quitar repos de repo-github-mcp (repos.json) desde la extensión.
 * El puente local escribe el archivo; los tokens nunca vuelven a la extensión (solo los últimos 4 caracteres).
 */
const $ = (selector) => document.querySelector(selector);

async function api(type, payload = {}) {
  const res = await chrome.runtime.sendMessage({ type, ...payload });
  if (!res?.ok) throw new Error(res?.error ?? 'Error desconocido.');
  return res;
}

function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), 3500);
}

function setMsg(text, kind = '') {
  $('#msg').textContent = text;
  $('#msg').className = `msg ${kind}`;
}

function render({ path, repos }) {
  $('#path').textContent = path;
  const body = $('#list');
  body.replaceChildren();
  if (!repos.length) {
    const tr = body.insertRow();
    tr.insertCell().textContent = 'Ningún repo todavía.';
    return;
  }
  for (const r of repos) {
    const tr = body.insertRow();
    tr.insertCell().textContent = r.repo;
    tr.insertCell().textContent = r.has_token ? (r.hint ? `…${r.hint}` : 'guardado') : 'falta';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ghost';
    button.textContent = 'Quitar';
    button.addEventListener('click', () => remove(r.repo));
    tr.insertCell().append(button);
  }
}

async function load() {
  try {
    render(await api('GET_REPOS'));
  } catch (err) {
    $('#path').textContent = 'No se pudo leer repos.json';
    setMsg(`${err.message} Comprueba que el puente esté en marcha y que repo-github-mcp esté en servers.json.`, 'err');
  }
}

async function add() {
  const repo = $('#repo').value.trim();
  const token = $('#token').value.trim();
  if (!repo || !token) { setMsg('Escribe el repo y el token.', 'err'); return; }
  $('#add').disabled = true;
  try {
    render(await api('REPOS_OP', { op: 'add', repo, token }));
    $('#repo').value = '';
    $('#token').value = '';
    setMsg('Guardado. Ya puedes usarlo desde el chat.', 'ok');
    toast('Repo guardado.');
  } catch (err) {
    setMsg(`No se guardó: ${err.message}`, 'err');
  }
  $('#add').disabled = false;
}

async function remove(repo) {
  if (!confirm(`¿Quitar ${repo} de repos.json? (la copia local clonada no se borra)`)) return;
  try {
    render(await api('REPOS_OP', { op: 'remove', repo }));
    toast(`Quitado: ${repo}`);
  } catch (err) {
    setMsg(err.message, 'err');
  }
}

$('#add').addEventListener('click', add);
$('#reload').addEventListener('click', load);
load();
