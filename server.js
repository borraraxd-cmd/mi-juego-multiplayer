// Servidor multijugador de Super Bear History: retransmite mensajes entre los jugadores de una sala.
// Funciona entre países y redes (no usa conexiones directas entre teléfonos).
const http = require('http');
const WebSocket = require('ws');
const PORT = process.env.PORT || 8080, PUBN = 12;
const server = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/plain' }); r.end('Super Bear History server OK'); });
const wss = new WebSocket.Server({ server, maxPayload: 96 * 1024 });
const rooms = new Map();
const fs = require('fs'), path = require('path');
// ---- Comunidad: mods y niveles subidos por los jugadores (se guardan en community.json)
const CFILE = path.join(__dirname, 'community.json');
let comm = { mod: [], level: [] };
try { const o = JSON.parse(fs.readFileSync(CFILE, 'utf8')); if (o && Array.isArray(o.mod) && Array.isArray(o.level)) comm = o; } catch (e) {}
let csT = 0; const csave = () => { clearTimeout(csT); csT = setTimeout(() => { try { fs.writeFileSync(CFILE, JSON.stringify(comm)); } catch (e) {} }, 800); };
function commMsg(c, d) {
  const k = d.k === 'level' ? 'level' : 'mod', A = comm[k];
  if (d.t === 'cl') { c.tx({ t: 'cl', k, items: A.slice(-100).reverse().map(q => ({ id: q.id, n: q.n, b: q.b, d: q.d, ts: q.ts })) }); }
  else if (d.t === 'cg') { const q = A.find(x => x.id === d.id); if (q) { q.d++; csave(); c.tx({ t: 'cg', k, id: q.id, data: q.data }); } else c.tx({ t: 'cg', k, id: d.id, m: 'No existe' }); }
  else if (d.t === 'cu') {
    c.up = (c.up | 0) + 1; if (c.up > 4) return c.tx({ t: 'cu', ok: 0, m: 'Demasiadas subidas seguidas' });
    const data = typeof d.data === 'string' ? d.data : ''; if (!data || data.length > 80000) return c.tx({ t: 'cu', ok: 0, m: 'Archivo demasiado grande o vacío' });
    if (k === 'mod') { try { const j = JSON.parse(data); if (!j || typeof j !== 'object') throw 0; } catch (e) { return c.tx({ t: 'cu', ok: 0, m: 'Datos no válidos' }); } }
    else { try { const j = JSON.parse(Buffer.from(data, 'base64').toString('utf8')); if (!j || typeof j !== 'object') throw 0; } catch (e) { return c.tx({ t: 'cu', ok: 0, m: 'Datos no válidos' }); } }
    const q = { id: Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), n: String(d.n || 'Sin nombre').slice(0, 24), b: String(d.b || 'Anónimo').slice(0, 16), d: 0, ts: Date.now(), data };
    A.push(q); if (A.length > 200) A.shift(); csave(); c.tx({ t: 'cu', ok: 1, id: q.id });
  }
}

const LK = (c, d) => { c.fur = d.fur | 0; c.furC = String(d.furC || '#ffffff').slice(0, 9); c.cc = String(d.cc || '#e53935').slice(0, 9); c.w = Array.isArray(d.w) ? d.w.slice(0, 12).map(String) : []; c.eyes = d.eyes | 0; };
const st = H => { const o = { t: 'room', code: H.code, host: 1, lv: H.lv, opt: H.opt, pub: H.pub ? 1 : 0, players: [...H.pl.values()].map(c => ({ id: c.id, pid: '', name: c.name, col: c.col, ready: c.ready, fur: c.fur, furC: c.furC, cc: c.cc, w: c.w, eyes: c.eyes })) }; H.pl.forEach(c => c.tx(o)); };
function hm(H, c, d) {
  if (d.t === 'look') { LK(c, d); st(H); }
  else if (d.t === 'lv' && c.id === 1) { H.lv = d.v | 0; st(H); }
  else if (d.t === 'ready') { c.ready = !!d.v; st(H); }
  else if (d.t === 'start' && c.id === 1) { if (d.lvl < 0) { if ([...H.pl.values()].every(x => x.ready)) { H.go = 1; H.pl.forEach(x => x.tx({ t: 'start', lvl: -1 })); } } else if (H.go) H.pl.forEach(x => x.tx({ t: 'start', lvl: d.lvl | 0, seed: d.seed | 0 })); }
  else if (d.t === 'opt' && c.id === 1) { if (d.k === 'col' || d.k === 'dmg') { H.opt[d.k] = d.v ? 1 : 0; st(H); } }
  else if (d.t === 'mx') { if (H.go) H.pl.forEach(x => { if (x.id !== c.id) x.tx({ t: 'mx', id: c.id, k: String(d.k || '').slice(0, 8), v: d.v }); }); }
  else if (d.t === 'vq') { if (H.go) H.pl.forEach(x => x.tx({ t: 'vq', id: c.id, n: c.name, lvl: d.lvl | 0 })); }
  else if (d.t === 'vv') { H.pl.forEach(x => x.tx({ t: 'vv', id: c.id, v: d.v ? 1 : 0 })); }
  else if (d.t === 'remo') { H.pl.forEach(x => x.tx({ t: 'remo', id: c.id, e: String(d.e || '').slice(0, 8) })); }
  else if (d.t === 'chat') { const m = String(d.m || '').slice(0, 140); if (m) H.pl.forEach(x => x.tx({ t: 'chat', id: c.id, n: c.name, m })); }
  else if (d.t === 'hit' || d.t === 'mpe') { const x = H.pl.get(d.to | 0); if (x) { d.from = c.id; x.tx(d); } }
  else if (d.t === 'pos') { d.id = c.id; H.pl.forEach(x => { if (x !== c) x.tx(d); }); }
  else if (d.t === 'leave') leave(H, c);
}
function leave(H, c) {
  if (!H.pl.has(c.id)) return;
  if (c.id === 1) { rooms.delete(H.code); H.pl.forEach(x => { if (x !== c) try { x.ws.close(); } catch (e) {} }); H.pl.clear(); }
  else { H.pl.delete(c.id); st(H); }
}
wss.on('connection', ws => {
  const c = { id: 0, ws, tx: o => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); } };
  let H = null; ws.isAlive = true; ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', raw => {
    let d; try { d = JSON.parse(raw); } catch (e) { return; }
    if (!d || typeof d !== 'object') return;
    if (d.t === 'cl' || d.t === 'cg' || d.t === 'cu') return commMsg(c, d);
    if (d.t === 'list') { const a = []; for (let i = 0; i < PUBN; i++) { const r = rooms.get('pub' + i); if (r) a.push({ slot: i, n: r.pl.size, host: (r.pl.get(1) || {}).name || 'Baaren', go: r.go }); } return c.tx({ t: 'list', rooms: a }); }
    if (d.t === 'create' && !H) {
      let code = '';
      if (d.pub) { for (let i = 0; i < PUBN; i++) if (!rooms.has('pub' + i)) { code = 'pub' + i; break; } if (!code) return c.tx({ t: 'err', m: 'No hay salas públicas libres' }); }
      else { do { code = String(100000 + Math.floor(Math.random() * 900000)); } while (rooms.has(code)); }
      H = { code, pub: !!d.pub, pl: new Map(), nid: 2, lv: -1, opt: { col: 0, dmg: 0 }, go: 0 }; rooms.set(code, H);
      c.id = 1; c.name = String(d.name || 'Baaren').slice(0, 12); c.col = d.col || null; LK(c, d); c.ready = false; H.pl.set(1, c); c.tx({ t: 'hi', id: 1 }); st(H); return;
    }
    if (d.t === 'join' && !H) {
      const r = rooms.get(String(d.code)); if (!r) return c.tx({ t: 'err', m: 'Código no válido o la sala ya no existe' });
      if (r.pl.size >= 4) return c.tx({ t: 'err', m: 'El grupo está lleno' });
      H = r; c.id = r.nid++; c.name = String(d.name || 'Baaren').slice(0, 12); c.col = d.col || null; LK(c, d); c.ready = false; r.pl.set(c.id, c); c.tx({ t: 'hi', id: c.id }); st(r);
      if (r.go) setTimeout(() => c.tx({ t: 'start', lvl: -1 }), 50); return;
    }
    if (!H || !H.pl.has(c.id)) return;
    hm(H, c, d);
  });
  ws.on('close', () => { if (H) leave(H, c); });
  ws.on('error', () => {});
});
setInterval(() => { wss.clients.forEach(ws => { if (!ws.isAlive) return ws.terminate(); ws.isAlive = false; try { ws.ping(); } catch (e) {} }); }, 30000);
server.listen(PORT, () => console.log('Servidor listo en el puerto ' + PORT));
