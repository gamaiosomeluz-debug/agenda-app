/* Armazenamento local (IndexedDB) e envio da fila para o Google Agenda.
   Usado pela página (app.js) e pelo service worker (sw.js). */
const AG_API = 'https://www.googleapis.com/calendar/v3';
const agP = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
let agDbP = null;
function agDb() {
  if (!agDbP) agDbP = new Promise((ok, no) => {
    const r = indexedDB.open('agenda', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('kv');
      d.createObjectStore('outbox', { keyPath: 'k', autoIncrement: true });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  return agDbP;
}
async function kvGet(k) { const d = await agDb(); return agP(d.transaction('kv').objectStore('kv').get(k)); }
async function kvSet(k, v) { const d = await agDb(); return agP(d.transaction('kv', 'readwrite').objectStore('kv').put(v, k)); }
async function obAll() { const d = await agDb(); return agP(d.transaction('outbox').objectStore('outbox').getAll()); }
async function obAdd(op) { const d = await agDb(); return agP(d.transaction('outbox', 'readwrite').objectStore('outbox').add(op)); }
async function obPut(op) { const d = await agDb(); return agP(d.transaction('outbox', 'readwrite').objectStore('outbox').put(op)); }
async function obDel(k) { const d = await agDb(); return agP(d.transaction('outbox', 'readwrite').objectStore('outbox').delete(k)); }

/* Envia a fila, na ordem. Para no primeiro problema de rede ou de login.
   Devolve {sent, status}: status 'ok' | 'offline' | 'auth' | 'busy'. */
let agFlushing = false;
async function flushOutbox() {
  if (agFlushing) return { sent: 0, status: 'busy' };
  agFlushing = true;
  let sent = 0;
  try {
    const tok = await kvGet('token');
    if (!tok || !tok.access || tok.exp < Date.now() + 30000) return { sent, status: 'auth' };
    const idmap = (await kvGet('idmap')) || {};
    const ops = await obAll();
    for (const op of ops) {
      const id = op.id && idmap[op.id] ? idmap[op.id] : op.id;
      if (id && String(id).startsWith('tmp-')) continue; // criação ainda não foi
      const cal = encodeURIComponent(op.cal || 'primary');
      let url, method, body;
      if (op.op === 'create') { url = `${AG_API}/calendars/${cal}/events?sendUpdates=all`; method = 'POST'; body = op.body; }
      else if (op.op === 'patch') { url = `${AG_API}/calendars/${cal}/events/${encodeURIComponent(id)}?sendUpdates=all`; method = 'PATCH'; body = op.body; }
      else { url = `${AG_API}/calendars/${cal}/events/${encodeURIComponent(id)}?sendUpdates=${op.notify ? 'all' : 'none'}`; method = 'DELETE'; }
      let res;
      try {
        res = await fetch(url, { method, headers: { Authorization: 'Bearer ' + tok.access, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      } catch (e) { return { sent, status: 'offline' }; }
      if (res.status === 401) return { sent, status: 'auth' };
      if (res.status === 429 || res.status >= 500) return { sent, status: 'offline' };
      if (res.ok || res.status === 404 || res.status === 410) {
        if (op.op === 'create' && res.ok) { const j = await res.json(); idmap[op.tmpId] = j.id; await kvSet('idmap', idmap); }
      } else {
        const errs = (await kvGet('errors')) || [];
        let msg = res.status + ''; try { msg = (await res.json()).error.message || msg; } catch (e) {}
        errs.push({ at: Date.now(), title: op.title || '', msg });
        await kvSet('errors', errs.slice(-20));
      }
      await obDel(op.k); sent++;
    }
    return { sent, status: 'ok' };
  } finally { agFlushing = false; }
}
